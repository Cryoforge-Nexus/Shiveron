import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISCORD_EMBED_DESCRIPTION_MAX_LENGTH } from '../../src/utils/constants.js';
import { buildTranslationEmbed } from '../../src/utils/discord/translationEmbed.js';
import { echoTranslator } from '../helpers.js';

test('the embed shows the text, a titled target flag, and the source in the footer', () => {
	const embed = buildTranslationEmbed(echoTranslator, {
		translatedText: 'Hello <@1>',
		targetLanguage: 'en',
		sourceLanguage: 'fr',
	}).toJSON();

	assert.equal(embed.description, 'Hello <@1>');
	assert.match(embed.title ?? '', /"lang":"EN"/);
	assert.match(embed.title ?? '', /🇺🇸/);
	assert.match(embed.footer?.text ?? '', /"sourceLang":"FR"/);
	assert.match(embed.footer?.text ?? '', /🇫🇷/);
});

test('the footer is omitted when the source is unknown', () => {
	const embed = buildTranslationEmbed(echoTranslator, {
		translatedText: 'x',
		targetLanguage: 'en',
		sourceLanguage: null,
	}).toJSON();

	assert.equal(embed.footer, undefined);
});

test('the message link becomes the embed URL', () => {
	const embed = buildTranslationEmbed(echoTranslator, {
		translatedText: 'x',
		targetLanguage: 'en',
		sourceLanguage: null,
		messageUrl: 'https://discord.com/channels/1/2/3',
	}).toJSON();

	assert.equal(embed.url, 'https://discord.com/channels/1/2/3');
});

test('a translation longer than the description limit is cut with an ellipsis', () => {
	const embed = buildTranslationEmbed(echoTranslator, {
		translatedText: 'a'.repeat(DISCORD_EMBED_DESCRIPTION_MAX_LENGTH + 500),
		targetLanguage: 'en',
		sourceLanguage: null,
	}).toJSON();

	assert.equal(embed.description?.length, DISCORD_EMBED_DESCRIPTION_MAX_LENGTH);
	assert.ok(embed.description?.endsWith('…'));
});

test('a translation at the limit is kept whole', () => {
	const text = 'a'.repeat(DISCORD_EMBED_DESCRIPTION_MAX_LENGTH);
	const embed = buildTranslationEmbed(echoTranslator, {
		translatedText: text,
		targetLanguage: 'en',
		sourceLanguage: null,
	}).toJSON();

	assert.equal(embed.description, text);
});
