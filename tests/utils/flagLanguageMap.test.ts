import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countryCodeToFlagEmoji, flagEmojiToLangCode, langCodeToFlagEmoji } from '../../src/utils/flagLanguageMap.js';

test('a flag maps to its primary language', () => {
	assert.equal(flagEmojiToLangCode('🇫🇷'), 'fr');
	assert.equal(flagEmojiToLangCode('🇩🇪'), 'de');
	assert.equal(flagEmojiToLangCode('🇯🇵'), 'ja');
});

test('anything that is not a single flag maps to nothing', () => {
	for (const input of ['👍', 'fr', '', '🇫', '🇫🇷🇩🇪', '🇽🇽']) {
		assert.equal(flagEmojiToLangCode(input), null, input);
	}
});

test('a language maps back to a flag', () => {
	assert.equal(langCodeToFlagEmoji('fr'), '🇫🇷');
	assert.equal(langCodeToFlagEmoji('xx'), '');
});

test('country codes convert to regional indicators', () => {
	assert.equal(countryCodeToFlagEmoji('de'), '🇩🇪');
});

test('every language the flag table produces has a flag of its own', () => {
	for (const flag of ['🇫🇷', '🇩🇪', '🇪🇸', '🇮🇹', '🇵🇹', '🇷🇺', '🇨🇳', '🇰🇷']) {
		const language = flagEmojiToLangCode(flag);
		assert.ok(language, flag);
		assert.notEqual(langCodeToFlagEmoji(language), '', language);
	}
});
