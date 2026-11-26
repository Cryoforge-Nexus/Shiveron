import {
	InteractionContextType,
	MessageFlags,
	SlashCommandBuilder,
	type ChatInputCommandInteraction,
} from 'discord.js';
import { BaseCommand } from '../../core/BaseCommand.js';
import type { Translator } from '../../core/I18N.js';
import type { ShiveronClient } from '../../core/ShiveronClient.js';

/** Sets the language used for the invoking member across all servers. */
export default class LanguageCommand extends BaseCommand {
	public data = new SlashCommandBuilder()
		.setName('language')
		.setDescription('Choose the language Shiveron uses when replying to you')
		.setDescriptionLocalizations({
			fr: 'Choisis la langue dans laquelle Shiveron te répond',
			de: 'Wähle die Sprache, in der Shiveron dir antwortet',
		})
		.setContexts(InteractionContextType.Guild, InteractionContextType.BotDM)
		.addStringOption((option) =>
			option
				.setName('language')
				.setDescription('Choose a language or restore the server default')
				.setDescriptionLocalizations({
					fr: 'Choisis une langue ou rétablis celle du serveur',
					de: 'Wähle eine Sprache oder verwende die Serversprache',
				})
				.setRequired(true)
				.addChoices(
					{ name: 'English', value: 'en' },
					{ name: 'Français', value: 'fr' },
					{ name: 'Deutsch', value: 'de' },
					{
						name: 'Server default',
						name_localizations: { fr: 'Langue du serveur', de: 'Serversprache' },
						value: 'default',
					},
				),
		);

	/**
	 * Updates the preference and confirms in the resulting reply language.
	 * @param client - The bot client instance.
	 * @param interaction - The command invocation.
	 * @param t - The translator bound to the member's current preference.
	 */
	public async execute(
		client: ShiveronClient,
		interaction: ChatInputCommandInteraction,
		t: Translator,
	): Promise<void> {
		const chosen = interaction.options.getString('language', true);
		const flags = interaction.inGuild() ? MessageFlags.Ephemeral : undefined;
		if (!['en', 'fr', 'de', 'default'].includes(chosen)) {
			await interaction.reply({ content: t('command.language.invalid'), flags });
			return;
		}
		await interaction.deferReply({ flags });
		const locale = chosen === 'default' ? null : chosen;
		const guild = interaction.guildId
			? await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId)
			: null;
		await client.userLanguageService.setLocale(interaction.user.id, locale);
		const reply = client.i18n.getTranslator(locale ?? guild?.lang ?? 'en', guild?.lang);
		await interaction.editReply(reply(locale ? 'command.language.saved' : 'command.language.reset'));
	}
}
