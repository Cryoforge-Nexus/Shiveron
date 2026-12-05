import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	assessMessage,
	conversationFactor,
	isRepeat,
	normalizeForRepeat,
	similarity,
} from '../../src/utils/chatQuality.js';
import { LEVELING_CHAT_MIN_LENGTH_FACTOR, LEVELING_CONVERSATION_MAX_BONUS } from '../../src/utils/constants.js';

test('normalizing ignores case, punctuation, mentions, links and stretched letters', () => {
	assert.equal(normalizeForRepeat('Hello, <@123> WORLD!!! https://example.com'), 'helloworld');
	assert.equal(normalizeForRepeat('sooooo good'), 'soogood');
	assert.equal(normalizeForRepeat('<:wave:1> 👋'), '');
});

test('similarity is 1 for equal text, 0 for unrelated text and high for a one-letter edit', () => {
	assert.equal(similarity('abc', 'abc'), 1);
	assert.equal(similarity('abcdef', 'uvwxyz'), 0);
	assert.ok(similarity('doesanyonewanttoplay', 'doesanyonewanttoplat') > 0.85);
	assert.equal(similarity('a', 'b'), 0);
});

test('isRepeat compares against every recent message', () => {
	assert.equal(isRepeat('hellothere', ['other', 'hellothere'], 0.85), true);
	assert.equal(isRepeat('hellothere', ['completelydifferent'], 0.85), false);
	assert.equal(isRepeat('hellothere', [], 0.85), false);
});

test('substance checks reject short and filler messages', () => {
	for (const content of ['', 'ok', 'lol', 'thanks', '<@1> <@2>', '👋👋👋', 'https://example.com/a/b']) {
		assert.equal(assessMessage(content).verdict, 'short', content);
	}
});

test('gibberish is recognised without rejecting normal chat in several languages', () => {
	for (const content of [
		'aaaaaaaaaaaa bbbbbbbbbbbb',
		'hahahahahahaha hahahaha',
		'qsdfqsdfqsdf wxcvbnwxcvbn',
		'spam spam spam spam spam',
		`${'x'.repeat(40)} yes`,
	]) {
		assert.equal(assessMessage(content).verdict, 'gibberish', content);
	}
	for (const content of [
		'Bonjour tout le monde, comment ça va ?',
		'Guten Morgen, wie geht es euch heute?',
		'ok je te rappelle ce soir',
		'Dziękuję bardzo za pomoc wczoraj',
		'これは普通のメッセージです ありがとう',
	]) {
		assert.equal(assessMessage(content).verdict, 'ok', content);
	}
});

test('the length factor rises from its floor to 1 and only long messages ask for verification', () => {
	const short = assessMessage('see you later');
	assert.equal(short.verdict, 'ok');
	assert.ok(short.lengthFactor >= LEVELING_CHAT_MIN_LENGTH_FACTOR && short.lengthFactor < 0.6);
	assert.equal(short.needsVerification, false);

	const long = assessMessage(
		'This message is deliberately long enough to reach the full gain, since it keeps going for quite a while longer than any ordinary message would',
	);
	assert.equal(long.lengthFactor, 1);
	assert.equal(long.needsVerification, true);
});

test('the conversation factor grows per partner and is capped', () => {
	assert.equal(conversationFactor(0), 1);
	assert.ok(conversationFactor(1) > 1);
	assert.equal(conversationFactor(50), 1 + LEVELING_CONVERSATION_MAX_BONUS);
});
