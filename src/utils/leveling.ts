import {
	LEVELING_CHAT_COOLDOWN_MS,
	LEVELING_CHAT_XP_MAX,
	LEVELING_CHAT_XP_MIN,
	LEVELING_PROGRESS_BAR_LENGTH,
	LEVELING_VOICE_MIN_HUMANS,
	LEVELING_VOICE_MUTED_XP_PER_TICK,
	LEVELING_VOICE_XP_PER_TICK,
	MS_PER_MINUTE,
} from './constants.js';

/** A reward role attached to a level. */
export interface LevelReward {
	level: number;
	roleId: string;
}

/** Position of a member inside the current level. */
export interface LevelProgress {
	level: number;
	/** XP earned since the level began. */
	current: number;
	/** XP between the start of the level and the start of the next one. */
	required: number;
}

/** A member currently in a voice channel, reduced to the facts the eligibility rules need. */
export interface VoiceParticipant {
	userId: string;
	channelId: string;
	bot: boolean;
	deafened: boolean;
	muted: boolean;
}

/** XP credited to one member for one voice tick. */
export interface VoiceAward {
	userId: string;
	channelId: string;
	xp: number;
}

/** Role changes needed to bring a member in line with the reward configuration. */
export interface RewardRolePlan {
	add: string[];
	remove: string[];
}

/**
 * XP needed to go from a level to the next one, using the MEE6 curve.
 * @param level - The level being completed, from 0.
 * @returns The XP between the start of `level` and the start of `level + 1`.
 */
export function xpToNextLevel(level: number): number {
	return 5 * level * level + 50 * level + 100;
}

/**
 * Total XP at which a level begins. The closed form of the sum of `xpToNextLevel` below that level; the product of three consecutive-style factors is always divisible by 6, so the arithmetic stays exact in integers.
 * @param level - The level to reach, from 0.
 * @returns The cumulative XP required.
 */
export function totalXpForLevel(level: number): number {
	return (5 * (level * (level - 1) * (2 * level - 1))) / 6 + 25 * level * (level - 1) + 100 * level;
}

/**
 * Derives the level from stored XP, so changing the curve needs no data migration.
 * @param xp - Total XP, chat and voice combined.
 * @returns The highest level whose threshold is not above `xp`.
 */
export function levelFromXp(xp: number): number {
	let level = 0;
	while (totalXpForLevel(level + 1) <= xp) {
		level++;
	}
	return level;
}

/**
 * Locates a member inside their current level.
 * @param xp - Total XP, chat and voice combined.
 * @returns The level with the XP earned in it and the XP it takes to finish it.
 */
export function levelProgress(xp: number): LevelProgress {
	const level = levelFromXp(xp);
	return { level, current: xp - totalXpForLevel(level), required: xpToNextLevel(level) };
}

/**
 * Renders a fixed-width text progress bar.
 * @param current - Progress made.
 * @param required - Progress needed to fill the bar.
 * @returns Filled and empty blocks, `LEVELING_PROGRESS_BAR_LENGTH` characters in total.
 */
export function progressBar(current: number, required: number): string {
	const ratio = required > 0 ? Math.min(Math.max(current / required, 0), 1) : 0;
	const filled = Math.floor(ratio * LEVELING_PROGRESS_BAR_LENGTH);
	return '▰'.repeat(filled) + '▱'.repeat(LEVELING_PROGRESS_BAR_LENGTH - filled);
}

/**
 * Estimates the time spent chatting, assuming one XP grant of average size per cooldown window.
 * @param chatXp - Total chat XP.
 * @returns Whole minutes, rounded to the nearest.
 */
export function estimateChatMinutes(chatXp: number): number {
	const averageGrant = (LEVELING_CHAT_XP_MIN + LEVELING_CHAT_XP_MAX) / 2;
	return Math.round((chatXp / averageGrant) * (LEVELING_CHAT_COOLDOWN_MS / MS_PER_MINUTE));
}

/**
 * Applies the voice eligibility rules to everyone currently in voice. A channel counts only while it holds enough non-bot members, the server's AFK channel never counts, and deafened members earn nothing. Muted members earn at the reduced rate.
 * @param participants - Every member currently in a voice channel of one server.
 * @param afkChannelId - The server's AFK channel, if it has one.
 * @returns One award per eligible member.
 */
export function voiceXpAwards(participants: readonly VoiceParticipant[], afkChannelId: string | null): VoiceAward[] {
	const humansByChannel = new Map<string, VoiceParticipant[]>();
	for (const participant of participants) {
		if (participant.bot || participant.channelId === afkChannelId) continue;
		const humans = humansByChannel.get(participant.channelId) ?? [];
		humans.push(participant);
		humansByChannel.set(participant.channelId, humans);
	}
	const awards: VoiceAward[] = [];
	for (const [channelId, humans] of humansByChannel) {
		if (humans.length < LEVELING_VOICE_MIN_HUMANS) continue;
		for (const human of humans) {
			if (human.deafened) continue;
			const xp = human.muted ? LEVELING_VOICE_MUTED_XP_PER_TICK : LEVELING_VOICE_XP_PER_TICK;
			awards.push({ userId: human.userId, channelId, xp });
		}
	}
	return awards;
}

/**
 * Decides which reward roles a member should gain and lose at a level. Rewards at or below the level count, including ones added after the member passed them. With stacking every earned role is kept; otherwise only the highest is, and any other reward role the member holds is removed.
 * @param rewards - Every reward configured for the server.
 * @param level - The member's current level.
 * @param stack - Whether earned rewards accumulate instead of replacing each other.
 * @param heldRoleIds - Roles the member currently has.
 * @returns Roles to add and to remove; roles outside the reward list are never touched.
 */
export function planRewardRoles(
	rewards: readonly LevelReward[],
	level: number,
	stack: boolean,
	heldRoleIds: ReadonlySet<string>,
): RewardRolePlan {
	const earned = rewards.filter((reward) => reward.level <= level).sort((a, b) => b.level - a.level);
	const wanted = new Set((stack ? earned : earned.slice(0, 1)).map((reward) => reward.roleId));
	const rewardRoleIds = new Set(rewards.map((reward) => reward.roleId));
	return {
		add: [...wanted].filter((roleId) => !heldRoleIds.has(roleId)),
		remove: stack ? [] : [...rewardRoleIds].filter((roleId) => !wanted.has(roleId) && heldRoleIds.has(roleId)),
	};
}
