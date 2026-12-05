import { DiscordAPIError, escapeMarkdown, GuildMember, RESTJSONErrorCodes, TextChannel } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import { ShiveronClient } from '../core/ShiveronClient.js';
import { interpolate } from '../utils/formatters.js';

/** Fires when a new member joins a guild. Sends the configured welcome message, prompts new members for a language and restores level reward roles. */
export default class GuildMemberAddEvent extends BaseEvent<'guildMemberAdd'> {
	public readonly name = 'guildMemberAdd';
	public once = false;

	/**
	 * Sends an interpolated join message to the configured join channel, if configured for the guild.
	 * @param client - The bot client instance.
	 * @param member - The GuildMember who just joined.
	 */
	public async execute(client: ShiveronClient, member: GuildMember): Promise<void> {
		void client.activityLogService.publish(
			member.guild,
			'members',
			'member_join',
			(t) => t('activity_log.detail.user', { user: member.id }),
			{ author: member },
		);
		void client.levelingService.restoreRewards(member);
		try {
			const currentGuild = await client.guildSettingsService.createOrGetGuildSettings(member.guild.id);

			if (!member.user.bot) {
				void this.promptForLanguage(client, member, currentGuild.lang);
			}

			if (currentGuild.joinChannelId && currentGuild.joinMessage) {
				const joinChannel = (await member.guild.channels.fetch(currentGuild.joinChannelId)) as TextChannel;

				joinChannel.send(
					interpolate(currentGuild.joinMessage, {
						user: member,
						server: member.guild,
						memberCount: member.guild.memberCount,
					}),
				);

				client.logger.debug(`Processed guild member ${member.id} arrival in ${member.guild.id}`);
			}
		} catch (error) {
			client.logger.error(`Failed to process ${this.name} : ${error}`);
		}
	}

	/** Sends the optional onboarding DM independently of the public welcome message. */
	private async promptForLanguage(client: ShiveronClient, member: GuildMember, guildLocale: string): Promise<void> {
		try {
			if (await client.userLanguageService.getLocale(member.id)) {
				return;
			}
			const t = client.i18n.getTranslator(guildLocale);
			await member.send({
				content: t('command.language.prompt', { server: escapeMarkdown(member.guild.name) }),
				allowedMentions: { parse: [] },
			});
		} catch (error) {
			if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.CannotSendMessagesToThisUser) {
				return;
			}
			client.logger.warn('Failed to prompt a new member for a language: ' + error);
		}
	}
}
