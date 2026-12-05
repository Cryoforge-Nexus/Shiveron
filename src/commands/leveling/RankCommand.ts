import {
	EmbedBuilder,
	InteractionContextType,
	MessageFlags,
	SlashCommandBuilder,
	type ChatInputCommandInteraction,
} from 'discord.js';
import { BaseCommand } from '../../core/BaseCommand.js';
import type { Translator } from '../../core/I18N.js';
import type { ShiveronClient } from '../../core/ShiveronClient.js';
import { MINUTES_PER_HOUR, SECONDS_PER_MINUTE } from '../../utils/constants.js';
import { estimateChatMinutes, levelProgress, progressBar } from '../../utils/leveling.js';

/** Shows a member's level, XP and ranking in the server. */
export default class RankCommand extends BaseCommand {
	public data = new SlashCommandBuilder()
		.setName('rank')
		.setDescription("Show your level and XP, or another member's")
		.setDescriptionLocalizations({
			fr: "Affiche ton niveau et ton XP, ou ceux d'un autre membre",
			de: 'Zeigt dein Level und deine XP oder die eines anderen Mitglieds',
		})
		.setContexts(InteractionContextType.Guild)
		.addUserOption((option) =>
			option.setName('member').setDescription('The member to look up').setDescriptionLocalizations({
				fr: 'Le membre à consulter',
				de: 'Das nachzuschlagende Mitglied',
			}),
		);

	/**
	 * Replies with an embed holding the shared level, a progress bar, chat and voice XP with their time equivalents, and the server rank. Chat time is an estimate derived from chat XP; voice time is the eligible time actually spent, muted time included.
	 * @param client - The bot client instance.
	 * @param interaction - The command invocation.
	 * @param t - The translator bound to the invoker's language.
	 */
	public async execute(
		client: ShiveronClient,
		interaction: ChatInputCommandInteraction,
		t: Translator,
	): Promise<void> {
		if (!interaction.inCachedGuild()) {
			await interaction.reply({ content: t('error.command_failed'), flags: MessageFlags.Ephemeral });
			return;
		}
		const settings = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
		if (!settings.levelingEnabled) {
			await interaction.reply({ content: t('leveling.disabled'), flags: MessageFlags.Ephemeral });
			return;
		}
		const user = interaction.options.getUser('member') ?? interaction.user;
		if (user.bot) {
			await interaction.reply({ content: t('command.rank.bot'), flags: MessageFlags.Ephemeral });
			return;
		}
		await interaction.deferReply();

		const stats = await client.levelingService.getMemberStats(interaction.guildId, user.id);
		const progress = levelProgress(stats.chatXp + stats.voiceXp);
		const viewed = interaction.options.getUser('member')
			? interaction.options.getMember('member')
			: interaction.member;
		const duration = (minutes: number): string =>
			t('leveling.duration', {
				hours: Math.floor(minutes / MINUTES_PER_HOUR),
				minutes: minutes % MINUTES_PER_HOUR,
			});

		const embed = new EmbedBuilder()
			.setColor('#46d8ef')
			.setAuthor({ name: viewed?.displayName ?? user.username })
			.setThumbnail(user.displayAvatarURL())
			.setDescription(
				[
					t('command.rank.level', { level: progress.level, rank: stats.rank }),
					t('command.rank.progress', {
						bar: progressBar(progress.current, progress.required),
						current: progress.current,
						required: progress.required,
					}),
				].join('\n'),
			)
			.addFields(
				{
					name: t('command.rank.chat'),
					value: t('command.rank.chat_value', {
						xp: stats.chatXp,
						time: duration(estimateChatMinutes(stats.chatXp)),
					}),
					inline: true,
				},
				{
					name: t('command.rank.voice'),
					value: t('command.rank.voice_value', {
						xp: stats.voiceXp,
						time: duration(Math.floor(stats.voiceSeconds / SECONDS_PER_MINUTE)),
					}),
					inline: true,
				},
				{
					name: t('command.rank.total'),
					value: t('command.rank.total_value', { xp: stats.chatXp + stats.voiceXp }),
					inline: true,
				},
			);
		await interaction.editReply({ embeds: [embed] });
	}
}
