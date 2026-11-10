import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const LOCALES_DIR = new URL('../../../src/locales/', import.meta.url);

type Bundle = { [key: string]: string | Bundle };

/** Flattens a nested bundle into dot-separated key paths mapped to their strings. */
function flatten(bundle: Bundle, prefix = ''): Map<string, string> {
	const entries = new Map<string, string>();
	for (const [key, value] of Object.entries(bundle)) {
		const keyPath = prefix ? `${prefix}.${key}` : key;
		if (typeof value === 'string') {
			entries.set(keyPath, value);
		} else {
			for (const [nestedPath, nestedValue] of flatten(value, keyPath)) {
				entries.set(nestedPath, nestedValue);
			}
		}
	}
	return entries;
}

const placeholders = (text: string): string[] =>
	[...text.matchAll(/\$\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();

const bundles = new Map(
	fs
		.readdirSync(LOCALES_DIR)
		.filter((file) => file.endsWith('.json'))
		.map((file) => [file.slice(0, -5), flatten(JSON.parse(fs.readFileSync(new URL(file, LOCALES_DIR), 'utf-8')))]),
);
const english = bundles.get('en');

test('the fallback locale exists', () => {
	assert.ok(english, 'en.json is the fallback and must exist');
});

for (const [locale, entries] of bundles) {
	if (locale === 'en' || !english) {
		continue;
	}

	test(`${locale} has exactly the keys of en`, () => {
		const missing = [...english.keys()].filter((key) => !entries.has(key));
		const extra = [...entries.keys()].filter((key) => !english.has(key));

		assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
	});

	test(`${locale} uses the same placeholders as en in every string`, () => {
		const mismatched = [...english]
			.filter(
				([key, text]) =>
					entries.has(key) && placeholders(text).join() !== placeholders(entries.get(key) ?? '').join(),
			)
			.map(([key]) => key);

		assert.deepEqual(mismatched, []);
	});
}

test('no locale string is empty', () => {
	const empty = [...bundles].flatMap(([locale, entries]) =>
		[...entries].filter(([, text]) => text.trim() === '').map(([key]) => `${locale}:${key}`),
	);

	assert.deepEqual(empty, []);
});
