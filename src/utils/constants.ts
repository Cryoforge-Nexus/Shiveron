// Time unit conversions (milliseconds)
export const MS_PER_SECOND = 1_000;
export const SECONDS_PER_MINUTE = 60;
export const MINUTES_PER_HOUR = 60;
export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;
export const MS_PER_MONTH = 2_592_000_000;
export const MS_PER_YEAR = 31_104_000_000;

// Discord API limits
// Hard cap imposed by Discord.
export const DISCORD_MAX_TIMEOUT_MS = 28 * MS_PER_DAY;
export const DISCORD_MAX_CHANNEL_NAME_LENGTH = 100;
export const DISCORD_SELECT_MENU_MAX_VALUES = 10;
export const DISCORD_EMBED_DESCRIPTION_MAX_LENGTH = 4096;

export const ACTIVITY_LOG_MESSAGE_EXCERPT_MAX_LENGTH = 1500;
export const ACTIVITY_LOG_INVITE_REFERENCE_LENGTH = 12;

// Guild activity log categories and their settings columns.
export const ACTIVITY_LOG_CHANNEL_SETTINGS = {
	messages: 'messageLogChannelId',
	voice: 'voiceLogChannelId',
	members: 'memberLogChannelId',
	roles: 'roleLogChannelId',
	moderation: 'moderationLogChannelId',
	server: 'serverLogChannelId',
	leveling: 'levelingLogChannelId',
} as const;

export type ActivityLogCategory = keyof typeof ACTIVITY_LOG_CHANNEL_SETTINGS;

const ACTIVITY_LOG_COLORS = {
	normal: 0x3498db,
	caution: 0xf1c40f,
	severe: 0xe74c3c,
} as const;

/** Title emoji and severity color for each activity event. */
export const ACTIVITY_LOG_APPEARANCE = {
	message_delete: ['🗑️', ACTIVITY_LOG_COLORS.caution],
	message_delete_bulk: ['🗑️', ACTIVITY_LOG_COLORS.severe],
	message_edit: ['✏️', ACTIVITY_LOG_COLORS.normal],
	voice_join: ['🔊', ACTIVITY_LOG_COLORS.normal],
	voice_leave: ['🔇', ACTIVITY_LOG_COLORS.normal],
	voice_move: ['🔀', ACTIVITY_LOG_COLORS.normal],
	voice_state: ['🎙️', ACTIVITY_LOG_COLORS.normal],
	voice_moderator_move: ['🔀', ACTIVITY_LOG_COLORS.caution],
	temp_voice_create: ['➕', ACTIVITY_LOG_COLORS.normal],
	temp_voice_delete: ['🗑️', ACTIVITY_LOG_COLORS.normal],
	temp_voice_transfer: ['🔑', ACTIVITY_LOG_COLORS.normal],
	member_join: ['👋', ACTIVITY_LOG_COLORS.normal],
	member_leave: ['🚪', ACTIVITY_LOG_COLORS.normal],
	member_update: ['👤', ACTIVITY_LOG_COLORS.caution],
	nickname_change: ['✏️', ACTIVITY_LOG_COLORS.normal],
	member_roles_added: ['➕', ACTIVITY_LOG_COLORS.caution],
	member_roles_removed: ['➖', ACTIVITY_LOG_COLORS.caution],
	member_kick: ['🥾', ACTIVITY_LOG_COLORS.severe],
	member_timeout: ['⏳', ACTIVITY_LOG_COLORS.caution],
	member_timeout_removed: ['🔓', ACTIVITY_LOG_COLORS.normal],
	moderation_command: ['🛡️', ACTIVITY_LOG_COLORS.normal],
	role_create: ['➕', ACTIVITY_LOG_COLORS.normal],
	role_delete: ['🗑️', ACTIVITY_LOG_COLORS.severe],
	role_update: ['🛡️', ACTIVITY_LOG_COLORS.caution],
	channel_create: ['➕', ACTIVITY_LOG_COLORS.normal],
	channel_delete: ['🗑️', ACTIVITY_LOG_COLORS.severe],
	channel_update: ['⚙️', ACTIVITY_LOG_COLORS.caution],
	guild_update: ['⚙️', ACTIVITY_LOG_COLORS.caution],
	thread_create: ['🧵', ACTIVITY_LOG_COLORS.normal],
	thread_update: ['✏️', ACTIVITY_LOG_COLORS.caution],
	thread_delete: ['🗑️', ACTIVITY_LOG_COLORS.severe],
	invite_create: ['🔗', ACTIVITY_LOG_COLORS.normal],
	invite_update: ['✏️', ACTIVITY_LOG_COLORS.caution],
	invite_delete: ['🔗', ACTIVITY_LOG_COLORS.caution],
	member_ban: ['🔨', ACTIVITY_LOG_COLORS.severe],
	member_unban: ['🔓', ACTIVITY_LOG_COLORS.normal],
	ban: ['🔨', ACTIVITY_LOG_COLORS.severe],
	kick: ['🥾', ACTIVITY_LOG_COLORS.severe],
	warn: ['⚠️', ACTIVITY_LOG_COLORS.caution],
	auto_ban: ['🔨', ACTIVITY_LOG_COLORS.severe],
	purge: ['🧹', ACTIVITY_LOG_COLORS.severe],
	level_up: ['⭐', ACTIVITY_LOG_COLORS.normal],
} as const;

// Interaction / collector timeouts
export const INTERACTION_TIMEOUT_MS = MS_PER_MINUTE;

// Application intervals
export const INFRACTION_EXPIRY_CHECK_INTERVAL_MS = 10 * MS_PER_MINUTE;

// Moderation defaults
export const DEFAULT_TIMEOUT_MS = MS_PER_HOUR;

// Translation (auto-detect)
// How far (0–1) the detected language's score must lead the server language's own score before a message is auto-translated. Measured on chat samples: slang such as "lol idk man" leads by about 0.14, the weakest genuine foreign line by about 0.21.
export const TRANSLATION_MIN_SCORE_GAP = 0.2;

// Messages shorter than this, once mentions, links, code and emoji are stripped, are not worth detecting.
export const TRANSLATION_MIN_MESSAGE_LENGTH = 12;

// How long a flag-reaction translation stays in the channel when the reactor's DMs are closed.
export const FLAG_TRANSLATION_FALLBACK_TTL_MS = MS_PER_MINUTE;

// Leveling
// Third-party defaults popularised by MEE6 (the curve itself is from its documentation); tune them here.
export const LEVELING_CHAT_COOLDOWN_MS = MS_PER_MINUTE;
export const LEVELING_CHAT_XP_MIN = 15;
export const LEVELING_CHAT_XP_MAX = 25;

// Chat message quality. Lengths count letters and digits left after mentions, links, code and emoji are removed.
export const LEVELING_CHAT_MIN_CHARS = 8;
export const LEVELING_CHAT_MIN_WORDS = 2;
// Length at which a message earns its full XP; shorter ones scale linearly from the minimum factor.
export const LEVELING_CHAT_FULL_LENGTH = 100;
export const LEVELING_CHAT_MIN_LENGTH_FACTOR = 0.4;

// A message is a repeat when it is at least this similar (Dice coefficient on character pairs) to one of the member's last few messages.
export const LEVELING_CHAT_REPEAT_HISTORY = 5;
export const LEVELING_CHAT_REPEAT_SIMILARITY = 0.85;
export const LEVELING_CHAT_REPEAT_WINDOW_MS = 10 * MS_PER_MINUTE;

// Gibberish heuristics: longest run of one character, distinct characters in total, distinct words per word, vowels per letter, and the longest plausible word.
export const LEVELING_CHAT_MAX_CHAR_RUN = 5;
export const LEVELING_CHAT_MIN_DISTINCT_CHARS = 5;
export const LEVELING_CHAT_MIN_DISTINCT_WORD_RATIO = 0.5;
export const LEVELING_CHAT_MIN_VOWEL_RATIO = 0.15;
export const LEVELING_CHAT_MAX_WORD_LENGTH = 30;

// Messages this long whose language the local detector cannot settle are checked by LibreTranslate, which must report at least this confidence (0 to 100). Each member is checked at most once per interval, and a slow or failed check lets the message through.
export const LEVELING_CHAT_VERIFY_MIN_CHARS = 20;
export const LEVELING_CHAT_VERIFY_MIN_CONFIDENCE = 20;
export const LEVELING_CHAT_VERIFY_INTERVAL_MS = 10 * MS_PER_SECOND;
export const LEVELING_CHAT_VERIFY_TIMEOUT_MS = 2 * MS_PER_SECOND;

// Active discussion: other members who wrote in the same channel within the window raise the gain by the bonus each, up to the maximum.
export const LEVELING_CONVERSATION_WINDOW_MS = 5 * MS_PER_MINUTE;
export const LEVELING_CONVERSATION_BONUS_PER_PARTNER = 0.25;
export const LEVELING_CONVERSATION_MAX_BONUS = 0.5;
export const LEVELING_CONVERSATION_MAX_ENTRIES = 30;

// How often members in voice channels are credited, and the XP granted per credit when unmuted or muted.
export const LEVELING_VOICE_TICK_MS = MS_PER_MINUTE;
export const LEVELING_VOICE_XP_PER_TICK = 6;
export const LEVELING_VOICE_MUTED_XP_PER_TICK = 3;

// A voice channel needs this many non-bot members for any of them to earn XP.
export const LEVELING_VOICE_MIN_HUMANS = 2;

// Highest level a reward can be attached to, the largest value of the `level` integer column, and the most rewards one server can hold (a select menu lists at most 25 options).
export const LEVELING_MAX_REWARD_LEVEL = 2_147_483_647;
export const LEVELING_MAX_REWARDS = 25;

export const LEVELING_LEADERBOARD_PAGE_SIZE = 10;
export const LEVELING_LEADERBOARD_MAX_ENTRIES = 100;
export const LEVELING_PROGRESS_BAR_LENGTH = 12;

// Guild settings columns and accepted values for where level-up announcements go.
export const LEVEL_UP_ANNOUNCEMENT_MODES = ['active', 'channel', 'off'] as const;
export type LevelUpAnnouncementMode = (typeof LEVEL_UP_ANNOUNCEMENT_MODES)[number];

// Presence
// Shown under the bot's name in the member list. Not translated: presence is set once per process, not per guild, so there is no locale to bind it to.
export const BOT_PRESENCE_TEXT = 'cryoforgenexus.com';

// Translation cache
// Entries held per cache before the least recently used one is evicted.
export const TRANSLATION_CACHE_MAX_ENTRIES = 500;

// Translation request timeouts
// Abort a translation or detection request that has not answered in this long. Inference is slow enough on CPU, and slower again when the pair pivots through English, that this is deliberately generous: it exists to fail a wedged backend, not to bound a merely slow one.
export const TRANSLATION_REQUEST_TIMEOUT_MS = 10_000;

// The availability probe reads a static list and answers immediately when the backend is healthy, so it is held to a much shorter deadline.
export const TRANSLATION_PROBE_TIMEOUT_MS = 5_000;
