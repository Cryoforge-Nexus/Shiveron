import {
	LEVELING_CHAT_FULL_LENGTH,
	LEVELING_CHAT_MAX_CHAR_RUN,
	LEVELING_CHAT_MAX_WORD_LENGTH,
	LEVELING_CHAT_MIN_CHARS,
	LEVELING_CHAT_MIN_DISTINCT_CHARS,
	LEVELING_CHAT_MIN_DISTINCT_WORD_RATIO,
	LEVELING_CHAT_MIN_LENGTH_FACTOR,
	LEVELING_CHAT_MIN_VOWEL_RATIO,
	LEVELING_CHAT_MIN_WORDS,
	LEVELING_CHAT_VERIFY_MIN_CHARS,
	LEVELING_CONVERSATION_BONUS_PER_PARTNER,
	LEVELING_CONVERSATION_MAX_BONUS,
} from './constants.js';
import { stripProtectedSpans } from './translationText.js';

/** Why a message earns no chat XP, or `ok` when it may. */
export type MessageVerdict = 'ok' | 'short' | 'gibberish';

/** What the local checks concluded about a message. */
export interface MessageAssessment {
	verdict: MessageVerdict;
	/** Share of the full gain the message's length earns, between the minimum factor and 1. Meaningful only when the verdict is `ok`. */
	lengthFactor: number;
	/** The message without mentions, links, code and emoji, to be sent for a language check when `needsVerification` is set. */
	prose: string;
	/** Whether the message passed every local check but is long enough, and its language unclear enough, to deserve a second opinion. */
	needsVerification: boolean;
}

const NON_ALPHANUMERIC = /[^\p{L}\p{N}]+/gu;
const LATIN_LETTER = /\p{Script=Latin}/u;
const VOWEL = /[aeiouyàâäéèêëîïôöùûüœæáíóúãõåøıİ]/iu;

/**
 * Reduces a message to the letters and digits that carry its content, so that casing, punctuation, spacing and embedded mentions or links do not hide a repeat.
 * @param content - The raw message text.
 * @returns The lower-cased alphanumeric text with repeated characters collapsed to two, possibly empty.
 */
export function normalizeForRepeat(content: string): string {
	return stripProtectedSpans(content)
		.toLowerCase()
		.replace(NON_ALPHANUMERIC, '')
		.replace(/(.)\1{2,}/gu, '$1$1');
}

/**
 * Dice coefficient over the character pairs of two strings.
 * @param a - First string.
 * @param b - Second string.
 * @returns A similarity between 0 and 1; two equal strings score 1, and a string shorter than two characters matches only an equal one.
 */
export function similarity(a: string, b: string): number {
	if (a === b) return 1;
	if (a.length < 2 || b.length < 2) return 0;
	const pairs = new Map<string, number>();
	for (let i = 0; i < a.length - 1; i++) {
		const pair = a.slice(i, i + 2);
		pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
	}
	let shared = 0;
	for (let i = 0; i < b.length - 1; i++) {
		const pair = b.slice(i, i + 2);
		const count = pairs.get(pair) ?? 0;
		if (count > 0) {
			pairs.set(pair, count - 1);
			shared++;
		}
	}
	return (2 * shared) / (a.length + b.length - 2);
}

/**
 * Length of the longest run of one repeated character.
 * @param text - The text to scan.
 * @returns The run length, 0 for an empty text.
 */
function longestRun(text: string): number {
	let longest = 0;
	let run = 0;
	let previous = '';
	for (const char of text) {
		run = char === previous ? run + 1 : 1;
		previous = char;
		if (run > longest) longest = run;
	}
	return longest;
}

/**
 * Tells whether a message is a near-copy of one of the author's recent messages.
 * @param normalized - The message after `normalizeForRepeat`.
 * @param recent - The author's recent messages after `normalizeForRepeat`.
 * @param threshold - Similarity from which two messages count as the same.
 * @returns `true` when any recent message reaches the threshold.
 */
export function isRepeat(normalized: string, recent: readonly string[], threshold: number): boolean {
	return recent.some((previous) => similarity(normalized, previous) >= threshold);
}

/**
 * Judges whether a word-like string looks like text a person wrote, using only the characters themselves.
 * @param words - The words of the message, lower-cased.
 * @param core - The message's letters and digits, lower-cased and without separators.
 * @returns `true` when the text looks like keyboard mashing or filler.
 */
function looksLikeGibberish(words: readonly string[], core: string): boolean {
	if (longestRun(core) > LEVELING_CHAT_MAX_CHAR_RUN) return true;
	if (new Set(core).size < LEVELING_CHAT_MIN_DISTINCT_CHARS) return true;
	if (words.some((word) => word.length > LEVELING_CHAT_MAX_WORD_LENGTH)) return true;
	if (words.length >= 4 && new Set(words).size / words.length < LEVELING_CHAT_MIN_DISTINCT_WORD_RATIO) return true;

	const letters = [...core].filter((char) => LATIN_LETTER.test(char));
	if (letters.length >= LEVELING_CHAT_MIN_CHARS) {
		const vowels = letters.filter((char) => VOWEL.test(char)).length;
		if (vowels / letters.length < LEVELING_CHAT_MIN_VOWEL_RATIO) return true;
	}
	return false;
}

/**
 * Applies the local quality checks to a message: enough substance, no obvious filler, and a length-based factor.
 * @param content - The raw message text.
 * @returns The assessment. The length factor rises linearly from the minimum factor at the minimum length to 1 at the full length.
 */
export function assessMessage(content: string): MessageAssessment {
	const prose = stripProtectedSpans(content);
	const words = prose
		.toLowerCase()
		.split(NON_ALPHANUMERIC)
		.filter((word) => word.length > 0);
	const core = words.join('');
	const rejected = (verdict: MessageVerdict): MessageAssessment => ({
		verdict,
		lengthFactor: 0,
		prose,
		needsVerification: false,
	});

	if (core.length < LEVELING_CHAT_MIN_CHARS || words.length < LEVELING_CHAT_MIN_WORDS) return rejected('short');
	if (looksLikeGibberish(words, core)) return rejected('gibberish');

	const span = LEVELING_CHAT_FULL_LENGTH - LEVELING_CHAT_MIN_CHARS;
	const progress = Math.min(1, (core.length - LEVELING_CHAT_MIN_CHARS) / span);
	return {
		verdict: 'ok',
		lengthFactor: LEVELING_CHAT_MIN_LENGTH_FACTOR + (1 - LEVELING_CHAT_MIN_LENGTH_FACTOR) * progress,
		prose,
		needsVerification: core.length >= LEVELING_CHAT_VERIFY_MIN_CHARS,
	};
}

/**
 * Computes the multiplier an active discussion earns.
 * @param partners - Distinct other members who wrote in the channel within the conversation window.
 * @returns 1 for someone talking alone, rising by a fixed bonus per partner up to the maximum bonus.
 */
export function conversationFactor(partners: number): number {
	return 1 + Math.min(LEVELING_CONVERSATION_MAX_BONUS, partners * LEVELING_CONVERSATION_BONUS_PER_PARTNER);
}
