import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	estimateChatMinutes,
	levelFromXp,
	levelProgress,
	planRewardRoles,
	progressBar,
	totalXpForLevel,
	voiceXpAwards,
	xpToNextLevel,
	type VoiceParticipant,
} from '../../src/utils/leveling.js';
import {
	LEVELING_PROGRESS_BAR_LENGTH,
	LEVELING_VOICE_MUTED_XP_PER_TICK,
	LEVELING_VOICE_XP_PER_TICK,
} from '../../src/utils/constants.js';

test('the curve matches the MEE6 reference thresholds', () => {
	assert.equal(xpToNextLevel(0), 100);
	assert.equal(xpToNextLevel(1), 155);
	assert.equal(totalXpForLevel(0), 0);
	assert.equal(totalXpForLevel(1), 100);
	assert.equal(totalXpForLevel(5), 1150);
	assert.equal(totalXpForLevel(10), 4675);
	assert.equal(totalXpForLevel(20), 23850);
	assert.equal(totalXpForLevel(50), 268375);
});

test('the closed form agrees with summing the per-level cost', () => {
	let sum = 0;
	for (let level = 0; level < 120; level++) {
		assert.equal(totalXpForLevel(level), sum);
		sum += xpToNextLevel(level);
	}
});

test('a level begins exactly at its threshold', () => {
	assert.equal(levelFromXp(0), 0);
	assert.equal(levelFromXp(99), 0);
	assert.equal(levelFromXp(100), 1);
	assert.equal(levelFromXp(254), 1);
	assert.equal(levelFromXp(255), 2);
	assert.equal(levelFromXp(totalXpForLevel(37) - 1), 36);
	assert.equal(levelFromXp(totalXpForLevel(37)), 37);
});

test('progress reports the XP inside the current level', () => {
	assert.deepEqual(levelProgress(0), { level: 0, current: 0, required: 100 });
	assert.deepEqual(levelProgress(130), { level: 1, current: 30, required: 155 });
});

test('the progress bar has a fixed width and never overflows', () => {
	assert.equal(progressBar(0, 100), '▱'.repeat(LEVELING_PROGRESS_BAR_LENGTH));
	assert.equal(progressBar(100, 100), '▰'.repeat(LEVELING_PROGRESS_BAR_LENGTH));
	assert.equal(progressBar(500, 100), '▰'.repeat(LEVELING_PROGRESS_BAR_LENGTH));
	assert.equal(progressBar(-5, 100), '▱'.repeat(LEVELING_PROGRESS_BAR_LENGTH));
	assert.equal(progressBar(1, 0), '▱'.repeat(LEVELING_PROGRESS_BAR_LENGTH));
	assert.equal(progressBar(50, 100).length, LEVELING_PROGRESS_BAR_LENGTH);
});

test('chat time assumes one average grant per cooldown window', () => {
	assert.equal(estimateChatMinutes(0), 0);
	assert.equal(estimateChatMinutes(20), 1);
	assert.equal(estimateChatMinutes(1200), 60);
});

const person = (userId: string, channelId: string, flags: Partial<VoiceParticipant> = {}): VoiceParticipant => ({
	userId,
	channelId,
	bot: false,
	deafened: false,
	muted: false,
	...flags,
});

test('voice XP goes to members who share a channel, at full speed', () => {
	const awards = voiceXpAwards([person('a', 'v1'), person('b', 'v1')], null);
	assert.deepEqual(awards, [
		{ userId: 'a', channelId: 'v1', xp: LEVELING_VOICE_XP_PER_TICK },
		{ userId: 'b', channelId: 'v1', xp: LEVELING_VOICE_XP_PER_TICK },
	]);
});

test('a member alone in a channel earns nothing, and bots do not count as company', () => {
	assert.deepEqual(voiceXpAwards([person('a', 'v1')], null), []);
	assert.deepEqual(voiceXpAwards([person('a', 'v1'), person('bot', 'v1', { bot: true })], null), []);
	assert.deepEqual(voiceXpAwards([person('a', 'v1'), person('b', 'v2')], null), []);
});

test('the AFK channel never pays', () => {
	assert.deepEqual(voiceXpAwards([person('a', 'afk'), person('b', 'afk')], 'afk'), []);
});

test('deafened members earn nothing but still count as company; muted members earn half', () => {
	const awards = voiceXpAwards(
		[person('a', 'v1', { deafened: true }), person('b', 'v1', { muted: true }), person('c', 'v1')],
		null,
	);
	assert.deepEqual(awards, [
		{ userId: 'b', channelId: 'v1', xp: LEVELING_VOICE_MUTED_XP_PER_TICK },
		{ userId: 'c', channelId: 'v1', xp: LEVELING_VOICE_XP_PER_TICK },
	]);
});

const rewards = [
	{ level: 10, roleId: 'ten' },
	{ level: 5, roleId: 'five' },
	{ level: 20, roleId: 'twenty' },
];

test('stacking grants every earned reward and removes nothing', () => {
	const plan = planRewardRoles(rewards, 12, true, new Set(['five', 'unrelated']));
	assert.deepEqual(plan, { add: ['ten'], remove: [] });
});

test('replacing keeps only the highest earned reward and removes the others', () => {
	const plan = planRewardRoles(rewards, 12, false, new Set(['five', 'unrelated']));
	assert.deepEqual(plan, { add: ['ten'], remove: ['five'] });
});

test('rewards added for levels already passed are granted at the next sync', () => {
	assert.deepEqual(planRewardRoles(rewards, 25, true, new Set()), {
		add: ['twenty', 'ten', 'five'],
		remove: [],
	});
	assert.deepEqual(planRewardRoles(rewards, 25, false, new Set(['ten'])), { add: ['twenty'], remove: ['ten'] });
});

test('below the first reward nothing is granted and a held replace-mode reward is not touched needlessly', () => {
	assert.deepEqual(planRewardRoles(rewards, 3, true, new Set()), { add: [], remove: [] });
	assert.deepEqual(planRewardRoles(rewards, 3, false, new Set()), { add: [], remove: [] });
	assert.deepEqual(planRewardRoles(rewards, 12, false, new Set(['ten'])), { add: [], remove: [] });
});
