// Keep the original table names and column types so pre-migration databases can be adopted in place.
export const migrations = [
	`
	CREATE TABLE IF NOT EXISTS "guildSettings" (
		"guildId" varchar(255) PRIMARY KEY,
		"joinChannelId" varchar(255),
		"joinMessage" varchar(255),
		"leaveChannelId" varchar(255),
		"leaveMessage" varchar(255),
		"logsChannelId" varchar(255),
		"tempChannelId" varchar(255),
		"createdAt" timestamptz NOT NULL,
		"updatedAt" timestamptz NOT NULL
	);

	ALTER TABLE "guildSettings"
		ADD COLUMN IF NOT EXISTS "maxWarnings" integer,
		ADD COLUMN IF NOT EXISTS lang varchar(255) NOT NULL DEFAULT 'en',
		ADD COLUMN IF NOT EXISTS "autoTranslate" boolean NOT NULL DEFAULT false,
		ADD COLUMN IF NOT EXISTS "autoTranslateBlacklist" varchar(255)[],
		ADD COLUMN IF NOT EXISTS "autoTranslateUserBlacklist" varchar(255)[],
		ADD COLUMN IF NOT EXISTS "autoTranslateRoleBlacklist" varchar(255)[],
		ADD COLUMN IF NOT EXISTS "boostChannelId" varchar(255),
		ADD COLUMN IF NOT EXISTS "boostMessage" varchar(255),
		ADD COLUMN IF NOT EXISTS "banChannelId" varchar(255),
		ADD COLUMN IF NOT EXISTS "banMessage" varchar(255);

	DO $migration$
	BEGIN
		IF EXISTS (
			SELECT FROM pg_attribute
			WHERE attrelid = '"guildSettings"'::regclass AND attname = 'nbWarningsMax' AND NOT attisdropped
		) THEN
			UPDATE "guildSettings" SET "maxWarnings" = "nbWarningsMax" WHERE "maxWarnings" IS NULL;
		END IF;
	END
	$migration$;

	CREATE TABLE IF NOT EXISTS infraction (
		id serial,
		"userId" varchar(255) NOT NULL,
		"guildId" varchar(255) NOT NULL,
		"enforcerId" varchar(255) NOT NULL,
		type varchar(255) NOT NULL,
		reason varchar(255),
		"endDate" timestamptz,
		ended boolean DEFAULT true,
		"createdAt" timestamptz NOT NULL,
		"updatedAt" timestamptz NOT NULL,
		PRIMARY KEY (id, "userId", "guildId")
	);
	CREATE INDEX IF NOT EXISTS infraction_user_id ON infraction ("userId");
	CREATE INDEX IF NOT EXISTS infraction_guild_id ON infraction ("guildId");
	CREATE INDEX IF NOT EXISTS infraction_type ON infraction (type);
	CREATE INDEX IF NOT EXISTS infraction_ended ON infraction (ended);

	CREATE TABLE IF NOT EXISTS "tempVoice" (
		"guildId" varchar(255) NOT NULL,
		"ownerId" varchar(255) NOT NULL,
		"channelId" varchar(255),
		"channelControlMessageId" varchar(255),
		"channelName" varchar(100) NOT NULL,
		"soundBoardEnabled" boolean NOT NULL DEFAULT false,
		"streamsEnabled" boolean NOT NULL DEFAULT false,
		"activitiesEnabled" boolean NOT NULL DEFAULT false,
		"privateChannel" boolean NOT NULL DEFAULT false,
		"messagesToKeep" integer DEFAULT 5,
		"successorIds" varchar(255)[] DEFAULT '{}',
		"createdAt" timestamptz NOT NULL,
		"updatedAt" timestamptz NOT NULL,
		PRIMARY KEY ("guildId", "ownerId")
	);
	CREATE INDEX IF NOT EXISTS temp_voice_owner_id ON "tempVoice" ("ownerId");

	CREATE TABLE IF NOT EXISTS "voiceACL" (
		"guildId" varchar(255) NOT NULL,
		"ownerId" varchar(255) NOT NULL,
		"memberId" varchar(255) NOT NULL,
		"hasAccess" boolean NOT NULL DEFAULT true,
		"createdAt" timestamptz NOT NULL,
		"updatedAt" timestamptz NOT NULL,
		PRIMARY KEY ("guildId", "ownerId", "memberId")
	);
	CREATE INDEX IF NOT EXISTS voice_a_c_l_member_id ON "voiceACL" ("memberId");
	CREATE INDEX IF NOT EXISTS voice_a_c_l_owner_id ON "voiceACL" ("ownerId");
	`,
	`
	CREATE TABLE IF NOT EXISTS "userLanguages" (
		"userId" varchar(255) PRIMARY KEY,
		locale varchar(255) NOT NULL
	);
	`,
	`
	ALTER TABLE "guildSettings"
		ADD COLUMN "messageLogChannelId" varchar(255),
		ADD COLUMN "voiceLogChannelId" varchar(255),
		ADD COLUMN "memberLogChannelId" varchar(255),
		ADD COLUMN "roleLogChannelId" varchar(255),
		ADD COLUMN "moderationLogChannelId" varchar(255),
		ADD COLUMN "serverLogChannelId" varchar(255);
	`,
	`
	ALTER TABLE "guildSettings"
		ADD COLUMN "levelingEnabled" boolean NOT NULL DEFAULT false,
		ADD COLUMN "levelUpMode" varchar(16) NOT NULL DEFAULT 'active' CHECK ("levelUpMode" IN ('active', 'channel', 'off')),
		ADD COLUMN "levelUpChannelId" varchar(255),
		ADD COLUMN "levelRewardsStack" boolean NOT NULL DEFAULT false;

	CREATE TABLE "memberLevel" (
		"guildId" varchar(255) NOT NULL,
		"userId" varchar(255) NOT NULL,
		"chatXp" integer NOT NULL DEFAULT 0,
		"voiceXp" integer NOT NULL DEFAULT 0,
		"voiceSeconds" integer NOT NULL DEFAULT 0,
		PRIMARY KEY ("guildId", "userId")
	);
	CREATE INDEX member_level_chat_xp ON "memberLevel" ("guildId", "chatXp" DESC);
	CREATE INDEX member_level_voice_xp ON "memberLevel" ("guildId", "voiceXp" DESC);

	CREATE TABLE "levelReward" (
		"guildId" varchar(255) NOT NULL,
		level integer NOT NULL,
		"roleId" varchar(255) NOT NULL,
		PRIMARY KEY ("guildId", level)
	);
	`,
	`
	ALTER TABLE "guildSettings" ADD COLUMN "levelingLogChannelId" varchar(255);
	`,
] as const;
