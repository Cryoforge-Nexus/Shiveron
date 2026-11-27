import {
	SlashCommandBuilder,
	ChatInputCommandInteraction,
	InteractionContextType,
	PermissionFlagsBits,
	MessageFlags,
} from 'discord.js';
import { BaseCommand } from '../../core/BaseCommand.js';
import { ShiveronClient } from '../../core/ShiveronClient.js';
import { ModerationAction, validateAuthor } from '../../utils/discord/moderation.js';

export default class WarnCommand extends BaseCommand {
	public override readonly logModerationUsage = true;

	public data = new SlashCommandBuilder()
		.setName('warn')
		.setDescription('Warn a member')
		.setDescriptionLocalizations({
			fr: 'Avertis un membre',
			de: 'Verwarnt ein Mitglied',
		})
		.setContexts(InteractionContextType.Guild)
		.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
		.addUserOption((option) =>
			option
				.setName('member')
				.setDescription('The user to warn')
				.setDescriptionLocalizations({
					fr: "L'utilisateur à avertis",
					de: 'Der zu verwarnende Benutzer',
				})
				.setRequired(true),
		)
		.addStringOption((option) =>
			option.setName('reason').setDescription('The reason of the warn').setDescriptionLocalizations({
				fr: "La raison de l'avertissement",
				de: 'Der Grund für die Verwarnung',
			}),
		);

	/**
	 * Issues a warning to the specified member, records the infraction, and bans them if they've hit the guild's max warnings threshold.
	 * @param client - The bot client instance.
	 * @param interaction - The slash command interaction, used to read options and send replies.
	 * @param t - Translation function for localized replies.
	 */
	public async execute(
		client: ShiveronClient,
		interaction: ChatInputCommandInteraction,
		t: (path: string, vars?: Record<string, any>) => string,
	): Promise<void> {
		if (!interaction.inCachedGuild()) {
			await interaction.reply({ content: t('error.command_failed'), flags: MessageFlags.Ephemeral });
			return;
		}
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const author = interaction.member;

		const target = interaction.options.getMember('member');
		const reason = interaction.options.getString('reason');

		if (!(await validateAuthor(interaction, target, author, t)) || !target) {
			return;
		}

		try {
			const warnCount =
				(await client.infractionService.countUserInfractionsByType(
					target.id,
					interaction.guildId,
					ModerationAction.WARN,
				)) + 1;

			await client.infractionService.createInfraction({
				userId: target.id,
				guildId: interaction.guildId,
				enforcerId: author.id,
				type: ModerationAction.WARN,
				reason: reason,
			});

			void client.activityLogService.moderation(interaction.guild, 'warn', author, target.id, reason);

			const currentGuild = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);

			if (currentGuild.maxWarnings === warnCount) {
				const banReason = t('command.warn.ban_reason');
				await target.ban({ reason: banReason });
				void client.activityLogService.moderation(interaction.guild, 'auto_ban', author, target.id, banReason);
				await client.infractionService.createInfraction({
					userId: target.id,
					guildId: interaction.guildId,
					enforcerId: author.id,
					type: ModerationAction.BAN,
					reason: banReason,
				});
				await interaction.editReply({ content: t('command.warn.success_banned', { user: target }) });
			} else {
				await interaction.editReply({ content: t('command.warn.success', { user: target, warnCount }) });
			}
		} catch (error) {
			client.logger.error(`Failed to warn user ${target} from guild ${interaction.guild.name}`);
			throw error;
		}
	}
}
