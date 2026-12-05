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
import type { LeaderboardKind } from '../../services/LevelingService.js';
import {
	INTERACTION_TIMEOUT_MS,
	LEVELING_LEADERBOARD_MAX_ENTRIES,
	LEVELING_LEADERBOARD_PAGE_SIZE,
} from '../../utils/constants.js';
import { paginateFromInteraction } from '../../utils/discord/pagination.js';
import { levelFromXp } from '../../utils/leveling.js';

const leaderboardKinds: readonly LeaderboardKind[] = ['chat', 'voice'];

/** Lists the members with the most chat or voice XP. */
export default class LeaderboardCommand extends BaseCommand {
	public data = new SlashCommandBuilder()
		.setName('leaderboard')
		.setDescription('Show the members with the most chat or voice XP')
		.setDescriptionLocalizations({
			fr: "Affiche les membres ayant le plus d'XP en discussion ou en vocal",
			de: 'Zeigt die Mitglieder mit den meisten Chat- oder Sprach-XP',
		})
		.setContexts(InteractionContextType.Guild)
		.addStringOption((option) =>
			option
				.setName('type')
				.setDescription('Which XP to rank')
				.setDescriptionLocalizations({ fr: 'Quel XP classer', de: 'Welche XP gerankt werden' })
				.setRequired(true)
				.addChoices(
					{ name: 'Chat', name_localizations: { fr: 'Discussion', de: 'Chat' }, value: 'chat' },
					{ name: 'Voice', name_localizations: { fr: 'Vocal', de: 'Sprache' }, value: 'voice' },
				),
		);

	/**
	 * Replies with the top members for the chosen kind of XP, paginated. Each line shows the member's shared level next to the XP being ranked.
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
		const kind = leaderboardKinds.find((candidate) => candidate === interaction.options.getString('type', true));
		if (!kind) {
			await interaction.reply({ content: t('error.command_failed'), flags: MessageFlags.Ephemeral });
			return;
		}
		await interaction.deferReply();

		const entries = await client.levelingService.getLeaderboard(
			interaction.guildId,
			kind,
			LEVELING_LEADERBOARD_MAX_ENTRIES,
		);
		if (!entries.length) {
			await interaction.editReply({ content: t('command.leaderboard.empty') });
			return;
		}
		const lines = entries.map((entry, index) =>
			t('command.leaderboard.entry', {
				position: index + 1,
				user: `<@${entry.userId}>`,
				level: levelFromXp(entry.chatXp + entry.voiceXp),
				xp: kind === 'chat' ? entry.chatXp : entry.voiceXp,
			}),
		);
		const pages: EmbedBuilder[] = [];
		for (let start = 0; start < lines.length; start += LEVELING_LEADERBOARD_PAGE_SIZE) {
			pages.push(
				new EmbedBuilder()
					.setColor('#46d8ef')
					.setTitle(t(`command.leaderboard.title.${kind}`))
					.setDescription(lines.slice(start, start + LEVELING_LEADERBOARD_PAGE_SIZE).join('\n')),
			);
		}
		await paginateFromInteraction(client, interaction, pages, INTERACTION_TIMEOUT_MS);
	}
}
