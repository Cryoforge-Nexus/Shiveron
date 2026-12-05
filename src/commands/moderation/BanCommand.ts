import {
	SlashCommandBuilder,
	ChatInputCommandInteraction,
	InteractionContextType,
	PermissionFlagsBits,
	MessageFlags,
	time,
} from 'discord.js';
import { BaseCommand } from '../../core/BaseCommand.js';
import { ShiveronClient } from '../../core/ShiveronClient.js';
import { ModerationAction, validateAuthor } from '../../utils/discord/moderation.js';
import { timeFromString } from '../../utils/formatters.js';

export default class BanCommand extends BaseCommand {
	public override readonly logModerationUsage = true;

	public data = new SlashCommandBuilder()
		.setName('ban')
		.setDescription('Bans a member from the server')
		.setDescriptionLocalizations({
			fr: 'Bannis un membre du serveur',
			de: 'Bannt ein Mitglied vom Server',
		})
		.setContexts(InteractionContextType.Guild)
		.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
		.addUserOption((option) =>
			option
				.setName('member')
				.setDescription('The user to ban')
				.setDescriptionLocalizations({
					fr: "L'utilisateur à bannir",
					de: 'Der zu bannende Benutzer',
				})
				.setRequired(true),
		)
		.addStringOption((option) =>
			option
				.setName('duration')
				.setDescription('The duration of the ban (amount followed by suffix : min,h,d,m or y)')
				.setDescriptionLocalizations({
					fr: "La durée du banissement (montant suivi d'un suffixe : min,h,d,m ou y)",
					de: 'Die Dauer des Banns (Betrag gefolgt von einem Suffix: min,h,d,m oder y)',
				}),
		)
		.addStringOption((option) =>
			option.setName('reason').setDescription('The reason of the ban').setDescriptionLocalizations({
				fr: 'La raison du banissement',
				de: 'Der Grund für den Bann',
			}),
		);

	/**
	 * Bans the specified member, optionally for a limited duration, and records the infraction.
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
		const timeString = await interaction.options.getString('duration');
		const reason = await interaction.options.getString('reason');

		if (!(await validateAuthor(interaction, target, author, t)) || !target) {
			return;
		}

		let bantime = 0;
		if (timeString) {
			try {
				bantime = timeFromString(timeString) as number;
			} catch (_error) {
				interaction.editReply({ content: t('error.invalid_time_format') });
				return;
			}
		}

		const endDateObject = new Date(Date.now() + bantime);
		try {
			await target.ban(reason ? { reason } : undefined);
			void client.activityLogService.moderation(interaction.guild, 'ban', author, target.id, reason);
			const timed = bantime !== 0;
			await client.infractionService.createInfraction({
				userId: target.id,
				guildId: interaction.guildId,
				enforcerId: author.id,
				type: ModerationAction.BAN,
				reason,
				...(timed ? { endDate: endDateObject, ended: false } : {}),
			});
			const content = timed
				? t('command.ban.success_temporary', { user: target, endDate: time(endDateObject) })
				: t('command.ban.success_permanent', { user: target });
			await interaction.editReply({ content });
		} catch (error) {
			client.logger.error(`Failed to ban user ${target} from guild ${interaction.guild.name}`);
			throw error;
		}
	}
}
