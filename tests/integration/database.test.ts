import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { GuildMember } from 'discord.js';
import { Database } from '../../src/core/Database.js';
import { ShiveronLogger } from '../../src/core/ShiveronLogger.js';
import { GuildSettingsService } from '../../src/services/GuildSettingsService.js';
import { InfractionService } from '../../src/services/InfractionService.js';
import { UserLanguageService } from '../../src/services/UserLanguageService.js';
import { VoiceService } from '../../src/services/VoiceService.js';
import { ModerationAction } from '../../src/utils/discord/moderation.js';

test(
	'PostgreSQL migrations and services handle existing schemas and concurrent startup',
	{
		skip: process.env['SHIVERON_TEST_PG'] !== '1',
		timeout: 20_000,
	},
	async (t) => {
		const logger = new ShiveronLogger();
		const db = new Database(logger);
		const second = new Database(logger);
		t.after(async () => {
			await Promise.all([db.pool.end(), second.pool.end()]);
		});

		await Promise.all([db.connect(), second.connect()]);
		const settings = new GuildSettingsService(db.pool, logger);
		const voice = new VoiceService(db.pool, logger);
		const infractions = new InfractionService(db.pool, logger);
		const guildId = randomUUID();
		const languages = new UserLanguageService(db.pool);
		assert.equal(await languages.getLocale(guildId), null);
		await languages.setLocale(guildId, 'fr');
		assert.equal(await languages.getLocale(guildId), 'fr');
		await languages.setLocale(guildId, 'de');
		assert.equal(await languages.getLocale(guildId), 'de');
		await languages.setLocale(guildId, null);
		assert.equal(await languages.getLocale(guildId), null);
		const ownerId = 'owner';
		const memberId = 'member';

		const settingsRows = await Promise.all(
			Array.from({ length: 5 }, () => settings.createOrGetGuildSettings(guildId)),
		);
		assert.ok(settingsRows.every(({ lang, autoTranslate }) => lang === 'en' && autoTranslate === false));
		const updated = await settings.updateGuildSettings({
			guildId,
			autoTranslate: true,
			autoTranslateRoleBlacklist: [memberId],
		});
		assert.deepEqual(updated?.autoTranslateRoleBlacklist, [memberId]);
		assert.equal(
			(await settings.updateGuildSettings({ guildId, autoTranslateRoleBlacklist: null }))
				?.autoTranslateRoleBlacklist,
			null,
		);
		assert.equal(await settings.isAutoTranslateOn(guildId), true);
		assert.ok(
			settingsRows.every(
				({ messageLogChannelId, roleLogChannelId }) =>
					messageLogChannelId === null && roleLogChannelId === null,
			),
		);
		await settings.updateGuildSettings({ guildId, messageLogChannelId: 'messages', roleLogChannelId: 'roles' });
		await settings.updateGuildSettings({ guildId, messageLogChannelId: null });
		const persisted = await new GuildSettingsService(second.pool, logger).getGuildSettingsById(guildId);
		assert.equal(persisted?.messageLogChannelId, null);
		assert.equal(persisted?.roleLogChannelId, 'roles');

		const owner = { id: ownerId, displayName: 'Audit' } as GuildMember;
		const channels = await Promise.all([
			voice.createOrGetTempVoice(guildId, owner),
			voice.createOrGetTempVoice(guildId, owner),
		]);
		assert.equal(channels.filter(({ created }) => created).length, 1);
		assert.deepEqual(channels[0].tempVoice.successorIds, []);
		assert.equal(
			(await voice.updateTempVoice({ guildId, ownerId, channelId: 'channel', messagesToKeep: null }))
				?.messagesToKeep,
			null,
		);
		assert.equal((await voice.getTempVoiceByChannelId('channel'))?.ownerId, ownerId);
		const concurrentClears = await Promise.all([
			voice.clearDeletedTempChannel(guildId, 'channel'),
			new VoiceService(second.pool, logger).clearDeletedTempChannel(guildId, 'channel'),
		]);
		assert.equal(concurrentClears.filter((cleared) => cleared === ownerId).length, 1);
		assert.equal((await voice.getTempVoiceByPK(guildId, ownerId))?.channelId, null);
		assert.equal((await voice.createOrUpdateVoiceACL(guildId, ownerId, memberId, true))?.hasAccess, true);
		assert.equal((await voice.createOrUpdateVoiceACL(guildId, ownerId, memberId, false))?.hasAccess, false);
		assert.equal(await voice.deleteTempVoice(guildId, ownerId), true);
		assert.deepEqual(await voice.getVoiceACLForTempVoice(guildId, ownerId), []);

		const first = await infractions.createInfraction({
			guildId,
			userId: memberId,
			enforcerId: ownerId,
			type: ModerationAction.WARN,
			ended: false,
			endDate: new Date(0),
		});
		const secondInfraction = await infractions.createInfraction({
			guildId,
			userId: memberId,
			enforcerId: ownerId,
			type: ModerationAction.WARN,
		});
		assert.ok(secondInfraction.id > first.id);
		assert.equal(secondInfraction.ended, true);
		assert.equal(await infractions.countUserInfractionsByType(memberId, guildId, ModerationAction.WARN), 2);
		assert.ok((await infractions.getExpiredInfractions()).some(({ id }) => id === first.id));
		assert.equal((await infractions.markAsEnded(first.id))?.ended, true);
		assert.equal(await infractions.deleteInfraction(first.id), true);
		assert.equal(await infractions.deleteInfraction(secondInfraction.id), true);
		assert.equal(await settings.deleteGuildSettings(guildId), true);
	},
);
