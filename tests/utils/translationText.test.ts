import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	hasTranslatableText,
	maskProtectedSpans,
	stripProtectedSpans,
	unmaskProtectedSpans,
} from '../../src/utils/translationText.js';

const SAMPLE =
	'Salut <@123456789> et <@&42>, voir https://example.com/a?b=1 <:pepe:987> `code` ```\nblock\n``` @everyone 👍🏽 🇫🇷 <t:1700000000:R>';

test('mask then unmask restores the original text exactly', () => {
	const { masked, spans } = maskProtectedSpans(SAMPLE);

	assert.equal(masked, 'Salut [0] et [1], voir [2] [3] [4] [5] [6] [7] [8] [9]');
	assert.equal(unmaskProtectedSpans(masked, spans), SAMPLE);
});

test('unmask tolerates an engine padding the brackets with spaces', () => {
	const { spans } = maskProtectedSpans('a <@1> b <@2>');

	assert.equal(unmaskProtectedSpans('x [ 0 ] y [1 ]', spans), 'x <@1> y <@2>');
});

test('unmask reports a lost placeholder', () => {
	const { spans } = maskProtectedSpans('a <@1> b <@2>');

	assert.equal(unmaskProtectedSpans('x [0] y', spans), null);
});

test('unmask reports a duplicated placeholder', () => {
	const { spans } = maskProtectedSpans('a <@1> b <@2>');

	assert.equal(unmaskProtectedSpans('[0] [1] [1]', spans), null);
});

test('text that already looks like a placeholder survives the round trip', () => {
	const { masked, spans } = maskProtectedSpans('see [0] and <@1>');

	assert.equal(spans.length, 2);
	assert.equal(unmaskProtectedSpans(masked, spans), 'see [0] and <@1>');
});

test('text without protected spans is left alone', () => {
	const { masked, spans } = maskProtectedSpans('just words');

	assert.equal(masked, 'just words');
	assert.deepEqual(spans, []);
	assert.equal(unmaskProtectedSpans('juste des mots', spans), 'juste des mots');
});

test('strip leaves only collapsed prose', () => {
	assert.equal(stripProtectedSpans('hello   <@1>  `x` world 🎉'), 'hello world');
	assert.equal(stripProtectedSpans('<@1> https://example.com 🎉'), '');
});

test('hasTranslatableText needs at least one letter', () => {
	assert.equal(hasTranslatableText('[0] [1]'), false);
	assert.equal(hasTranslatableText('123 !!'), false);
	assert.equal(hasTranslatableText('[0] été'), true);
	assert.equal(hasTranslatableText('日本語'), true);
});
