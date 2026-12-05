import { type Interaction, MessageFlags } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import { ShiveronClient } from '../core/ShiveronClient.js';

/** Fires on every Discord interaction. Routes slash commands to their handlers with personal localization with server fallback. */
export default class InterationCreateEvent extends BaseEvent<'interactionCreate'> {
	public readonly name = 'interactionCreate';
	public once = false;

	/**
	 * Handles incoming interactions. For slash commands, resolves the guild locale, builds a `t()` translation function, and dispatches to the matching command's `execute` method.
	 * @param client - The bot client instance.
	 * @param interaction - The Interaction object from Discord (may be any interaction type).
	 */
	public async execute(client: ShiveronClient, interaction: Interaction): Promise<void> {
		if (interaction.isAutocomplete()) {
			const command = client.commands.get(interaction.commandName);
			if (command?.autocomplete) {
				try {
					await command.autocomplete(client, interaction);
				} catch (error) {
					client.logger.error(`Failed to handle autocomplete for ${interaction.commandName}: ${error}`);
				}
			}
			return;
		}

		if (!interaction.isChatInputCommand()) {
			return;
		}
		const command = client.commands.get(interaction.commandName);

		if (!command) {
			client.logger.error(`No command matching ${interaction.commandName} was found.`);
			return;
		}

		if (command.logModerationUsage && interaction.inCachedGuild()) {
			const commandPath = [
				interaction.commandName,
				interaction.options.getSubcommandGroup(false),
				interaction.options.getSubcommand(false),
			]
				.filter(Boolean)
				.join(' ');
			void client.activityLogService.publish(
				interaction.guild,
				'moderation',
				'moderation_command',
				(t) => t('activity_log.detail.command_used', { user: interaction.user.id, command: commandPath }),
				{ author: interaction.member },
			);
		}

		let lang = 'en';
		try {
			if (interaction.guildId) {
				const currentGuild = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
				lang = currentGuild.lang;
			}
		} catch (error) {
			client.logger.error(
				`Error fetching guild settings for I18N. Using default localisation 'en' instead : ${error}`,
			);
		}

		const t = await client.getUserTranslator(interaction.user.id, lang);

		try {
			await command.execute(client, interaction, t);
			if (interaction.guild) {
				client.logger.debug(`Executed command ${command.data.name} in guild ${interaction.guild.id}`);
			}
		} catch (error) {
			client.logger.error(`Failed to process ${this.name} for the command ${interaction.commandName} : ${error}`);
			// Awaited so a token that expired while the command ran is logged here instead of surfacing as an unhandled rejection.
			const failure = { content: t('error.command_failed'), flags: MessageFlags.Ephemeral } as const;
			try {
				await (interaction.replied || interaction.deferred
					? interaction.followUp(failure)
					: interaction.reply(failure));
			} catch (replyError) {
				client.logger.error(`Could not report the failure of ${interaction.commandName}: ${replyError}`);
			}
		}
	}
}
