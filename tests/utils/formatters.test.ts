import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_MONTH, MS_PER_YEAR } from '../../src/utils/constants.js';
import { interpolate, timeFromString } from '../../src/utils/formatters.js';

test('interpolate replaces every occurrence of every key', () => {
	assert.equal(interpolate('${a}-${b}-${a}', { a: 1, b: 'x' }), '1-x-1');
});

test('interpolate leaves unknown placeholders as written', () => {
	assert.equal(interpolate('hi ${who}, ${missing}', { who: 'Ada' }), 'hi Ada, ${missing}');
});

test('interpolate does not expand placeholders found inside a value', () => {
	assert.equal(interpolate('${user}: ${reason}', { user: '${reason}', reason: 'spam' }), '${reason}: spam');
});

test('interpolate ignores keys inherited from the prototype', () => {
	assert.equal(interpolate('${toString}', {}), '${toString}');
});

test('timeFromString converts every unit', () => {
	assert.equal(timeFromString('30min'), 30 * MS_PER_MINUTE);
	assert.equal(timeFromString('2h'), 2 * MS_PER_HOUR);
	assert.equal(timeFromString('7d'), 7 * MS_PER_DAY);
	assert.equal(timeFromString('1m'), MS_PER_MONTH);
	assert.equal(timeFromString('1y'), MS_PER_YEAR);
});

test('timeFromString is case and space tolerant', () => {
	assert.equal(timeFromString('5MIN'), 5 * MS_PER_MINUTE);
	assert.equal(timeFromString(' 3 H '), 3 * MS_PER_HOUR);
});

test('timeFromString rejects malformed durations', () => {
	for (const input of ['', '5', 'h', '1.5h', '1e3h', '-5h', '10x', '2 weeks', 'abc']) {
		assert.throws(() => timeFromString(input), Error, input);
	}
});

test('timeFromString rejects zero', () => {
	assert.throws(() => timeFromString('0h'), /equal or inferior to 0/);
});
