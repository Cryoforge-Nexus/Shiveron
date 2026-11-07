import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_MONTH, MS_PER_YEAR } from './constants.js';

/**
 * Replaces all `${key}` placeholders in a template string with the corresponding values from `data`.
 *
 * Substitution is a single pass, so a value that itself contains `${other}` (a username, say) is inserted verbatim rather than expanded by a later key. A placeholder with no matching key is left as written.
 * @param template - A string containing `${key}` placeholders.
 * @param data - A key-value map where each key matches a placeholder in the template.
 * @returns The template with all matching placeholders replaced by their stringified values.
 */
export function interpolate(template: string, data: Record<string, unknown>): string {
	return template.replace(/\$\{(\w+)\}/g, (placeholder, key: string) =>
		Object.hasOwn(data, key) ? String(data[key]) : placeholder,
	);
}

const TIME_UNIT_MS: Readonly<Record<string, number>> = {
	min: MS_PER_MINUTE,
	h: MS_PER_HOUR,
	d: MS_PER_DAY,
	m: MS_PER_MONTH,
	y: MS_PER_YEAR,
};

/**
 * Parses a human-readable time string (e.g., `"30min"`, `"2h"`, `"7d"`, `"1m"`, `"1y"`) into milliseconds.
 * @param timeString - A positive integer followed by a unit suffix, in any case: `min` (minutes), `h` (hours), `d` (days), `m` (months ~30d), `y` (years ~360d).
 * @returns The equivalent duration in milliseconds.
 * @throws If the string is malformed, the number is 0, or the unit is unrecognized.
 */
export function timeFromString(timeString: string): number {
	const match = /^\s*(\d+)\s*(min|[hdmy])\s*$/i.exec(timeString);
	const amount = Number(match?.[1]);
	const unitMs = TIME_UNIT_MS[(match?.[2] ?? '').toLowerCase()];

	if (!match || unitMs === undefined) {
		throw new Error(`Invalid duration "${timeString}": expected a whole number followed by min, h, d, m or y`);
	}
	if (amount <= 0) {
		throw new Error('The time cannot be equal or inferior to 0');
	}

	return amount * unitMs;
}
