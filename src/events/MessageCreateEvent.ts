import { ChannelType, type OmitPartialGroupDMChannel, type Message } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import { ShiveronClient } from '../core/ShiveronClient.js';
import { TRANSLATION_MIN_MESSAGE_LENGTH } from '../utils/constants.js';
import { buildTranslationEmbed } from '../utils/discord/translationEmbed.js';

/** Credits chat XP, then automatically translates foreign messages into the server or temporary voice channel language. */
export default class MessageCreateEvent extends BaseEvent<'messageCreate'> {
	public readonly name = 'messageCreate';
	public once = false;

	/**
	 * Checks eligible guild messages outside the automatic-translation exclusions. Detection and translation use the owner's supported preference in temporary voice chat, or the server language elsewhere.
	 * @param client - The bot client instance.
	 * @param message - The newly created message.
	 */
	public async execute(client: ShiveronClient, message: OmitPartialGroupDMChannel<Message>): Promise<void> {
		if (message.author.bot || message.webhookId || !message.guildId) {
			return;
		}
		// Awarded before the translation work and outside its try block, so a translation failure never costs XP.
		await client.levelingService.awardMessageXp(message);
		// Cheap precheck on the raw text; the service measures the length again without mentions, links and emoji.
		if (message.content.length < TRANSLATION_MIN_MESSAGE_LENGTH) {
			return;
		}

		try {
			const currentGuild = await client.guildSettingsService.createOrGetGuildSettings(message.guildId);
			if (!currentGuild.autoTranslate || !currentGuild.lang) {
				return;
			}

			const blacklistedRoles = currentGuild.autoTranslateRoleBlacklist ?? [];
			const isBlacklisted =
				currentGuild.autoTranslateBlacklist?.includes(message.channelId) ||
				currentGuild.autoTranslateUserBlacklist?.includes(message.author.id) ||
				message.member?.roles.cache.hasAny(...blacklistedRoles);
			if (isBlacklisted) {
				return;
			}

			let preferredLocale: string | null = null;
			if (message.channel.type === ChannelType.GuildVoice) {
				const tempVoice = await client.voiceService.findTempVoiceInGuild(message.guildId, message.channelId);
				if (tempVoice) {
					preferredLocale = await client.getPreferredLocale(tempVoice.ownerId);
				}
			}
			const targetLanguage =
				(preferredLocale && (await client.libreTranslate.resolveLanguage(preferredLocale))) ||
				currentGuild.lang;
			const locale = preferredLocale ?? currentGuild.lang;
			const detection = client.libreTranslate.detectForeignLanguage(message.content, targetLanguage);
			if (!detection) {
				return;
			}

			const { translatedText, sourceLanguage } = await client.libreTranslate.translate(
				message.content,
				targetLanguage,
				detection.reliable ? detection.language : undefined,
			);
			if (sourceLanguage === targetLanguage) {
				return;
			}

			const embed = buildTranslationEmbed(client.i18n.getTranslator(locale, currentGuild.lang), {
				translatedText,
				targetLanguage,
				sourceLanguage,
			});

			await message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
			client.logger.debug(
				`Auto-translated message ${message.id} from ${sourceLanguage} to ${targetLanguage} in guild ${message.guildId}`,
			);
		} catch (error) {
			client.logger.error(`Failed to process ${this.name} for message ${message.id}: ${error}`);
		}
	}
}
