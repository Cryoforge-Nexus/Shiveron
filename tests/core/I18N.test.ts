import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { I18N } from '../../src/core/I18N.js';

const originalCwd = process.cwd();
let workDir = '';
const i18n = new I18N();

before(() => {
	workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiveron-i18n-'));
	fs.mkdirSync(path.join(workDir, 'dist/locales'), { recursive: true });
	fs.writeFileSync(
		path.join(workDir, 'dist/locales/en.json'),
		JSON.stringify({ greet: 'Hello ${name}', nested: { deep: 'en deep' }, onlyEn: 'only en' }),
	);
	fs.writeFileSync(path.join(workDir, 'dist/locales/fr.json'), JSON.stringify({ greet: 'Bonjour ${name}' }));
	fs.writeFileSync(path.join(workDir, 'dist/locales/de.json'), JSON.stringify({ greet: 'Hallo ${name}' }));
	fs.writeFileSync(path.join(workDir, 'dist/locales/notes.txt'), 'not a locale');

	process.chdir(workDir);
	i18n.loadLocales();
});

after(() => {
	process.chdir(originalCwd);
	fs.rmSync(workDir, { recursive: true, force: true });
});

test('translates in the requested locale and interpolates', () => {
	assert.equal(i18n.translate('fr', 'greet', { name: 'Ada' }), 'Bonjour Ada');
	assert.equal(i18n.getTranslator('en')('greet', { name: 'Ada' }), 'Hello Ada');
});

test('resolves nested paths', () => {
	assert.equal(i18n.translate('en', 'nested.deep'), 'en deep');
});

test('an unknown locale falls back to en', () => {
	assert.equal(i18n.translate('xx', 'greet', { name: 'Ada' }), 'Hello Ada');
});

test('a missing personal translation falls back to the guild and then English', () => {
	const t = i18n.getTranslator('de', 'fr');
	assert.equal(t('greet', { name: 'Ada' }), 'Hallo Ada');
	const missingPersonal = i18n.getTranslator('xx', 'fr');
	assert.equal(missingPersonal('greet', { name: 'Ada' }), 'Bonjour Ada');
	assert.equal(t('onlyEn'), 'only en');
	assert.equal(i18n.translate('fr', 'onlyEn'), 'only en');
});
test('a key missing in all locales surfaces the raw path', () => {
	assert.equal(i18n.translate('en', 'nested'), 'nested');
	assert.equal(i18n.translate('en', 'nested.deep.deeper'), 'nested.deep.deeper');
});

test('loading fails clearly when the locales folder is missing', () => {
	const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'shiveron-empty-'));
	process.chdir(empty);
	try {
		assert.throws(() => new I18N().loadLocales(), /Locales folder not found/);
	} finally {
		process.chdir(workDir);
		fs.rmSync(empty, { recursive: true, force: true });
	}
});
