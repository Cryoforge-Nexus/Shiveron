import {
	SlashCommandBuilder,
	ChatInputCommandInteraction,
	ChannelType,
	InteractionContextType,
	PermissionFlagsBits,
	MessageFlags,
	type GuildTextBasedChannel,
} from 'discord.js';
import { BaseCommand } from '../../core/BaseCommand.js';
import { ShiveronClient } from '../../core/ShiveronClient.js';

export default class PurgeCommand extends BaseCommand {
	public override readonly logModerationUsage = true;

	public data = new SlashCommandBuilder()
		.setName('purge')
		.setDescription('Removes a number of messages from a channel')
		.setDescriptionLocalizations({
			fr: "Supprime un nombre de messages d'un salon",
			de: 'Löscht eine Anzahl von Nachrichten aus einem Kanal',
		})
		.setContexts(InteractionContextType.Guild)
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
		.addIntegerOption((option) =>
			option
				.setName('amount')
				.setDescription('The amount of messages to delete')
				.setDescriptionLocalizations({
					fr: 'Le nombre de messages à supprimer',
					de: 'Die Anzahl der zu löschenden Nachrichten',
				})
				.setRequired(true),
		)
		.addChannelOption((option) =>
			option
				.setName('channel')
				.setDescription('The channel in which the messages will be deleted')
				.setDescriptionLocalizations({
					fr: 'Le salon dans lequel les messages seront supprimés',
					de: 'Der Kanal, in dem die Nachrichten gelöscht werden',
				})
				.addChannelTypes(ChannelType.GuildText),
		)
		.addUserOption((option) =>
			option
				.setName('user')
				.setDescription('The user whose messages will be deleted')
				.setDescriptionLocalizations({
					fr: "L'utilisateur dont les messages seront supprimés",
					de: 'Der Benutzer, dessen Nachrichten gelöscht werden',
				}),
		);

	/**
	 * Deletes the specified number of messages from a channel, handling both bulk-deletable and older messages.
	 * @param client - Bot client providing activity log delivery.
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

		const messageAmount = interaction.options.getInteger('amount');
		const channel = (interaction.options.getChannel('channel') as GuildTextBasedChannel) || interaction.channel;
		const targetUser = interaction.options.getUser('user');

		if (!channel || !messageAmount || messageAmount < 1) {
			await interaction.editReply({ content: t('command.purge.error_invalid_count') });
			return;
		}

		const messageList = await channel.messages.fetch({ limit: messageAmount });

		const filteredMessages = targetUser
			? messageList.filter((message) => message.author.id === targetUser.id)
			: messageList;

		const [bulkDeletableMessages, notBulkDeletableMessages] = filteredMessages.partition(
			(message) => message.bulkDeletable,
		);

		let deleted = 0;
		try {
			deleted = (await channel.bulkDelete(bulkDeletableMessages)).size;
			for (const message of notBulkDeletableMessages.values()) {
				await message.delete();
				deleted++;
			}
		} finally {
			if (deleted) {
				void client.activityLogService.publish(
					interaction.guild,
					'moderation',
					'purge',
					(translate) =>
						translate('activity_log.detail.purge', {
							moderator: interaction.user.id,
							channel: channel.id,
							count: deleted,
						}),
					{ author: interaction.member },
				);
			}
		}

		const successKey = targetUser ? 'command.purge.success_user' : 'command.purge.success';
		await interaction.editReply({ content: t(successKey, { amount: deleted, channel, user: targetUser }) });
	}
}
