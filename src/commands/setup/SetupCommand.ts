import {
	SlashCommandBuilder,
	ChatInputCommandInteraction,
	InteractionContextType,
	PermissionFlagsBits,
	EmbedBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	ActionRowBuilder,
	time,
	Message,
	ComponentType,
	GuildMember,
	MessageFlags,
	StringSelectMenuInteraction,
	ButtonBuilder,
	ButtonStyle,
	TextChannel,
	ChannelSelectMenuBuilder,
	ChannelType,
	ChannelSelectMenuInteraction,
	MentionableSelectMenuBuilder,
	MentionableSelectMenuInteraction,
	RoleSelectMenuBuilder,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
	MessageComponentInteraction,
	type Interaction,
} from 'discord.js';
import { BaseCommand } from '../../core/BaseCommand.js';
import type { Translator } from '../../core/I18N.js';
import { ShiveronClient } from '../../core/ShiveronClient.js';
import type { GuildSettings } from '../../models/GuildSettings.js';
import { awaitAuthorizedComponentInteraction, awaitAuthorizedMessage } from '../../utils/discord/interactions.js';
import {
	ACTIVITY_LOG_CHANNEL_SETTINGS,
	INTERACTION_TIMEOUT_MS,
	LEVELING_MAX_REWARDS,
	LEVELING_MAX_REWARD_LEVEL,
	type ActivityLogCategory,
} from '../../utils/constants.js';
import type { LevelRewardRow } from '../../models/LevelReward.js';

const activityLogCategories = Object.keys(ACTIVITY_LOG_CHANNEL_SETTINGS) as ActivityLogCategory[];

export default class SetupCommand extends BaseCommand {
	public data = new SlashCommandBuilder()
		.setName('setup')
		.setDescription('Configure the bot in your server')
		.setDescriptionLocalizations({
			fr: 'Configurez le bot dans votre serveur',
			de: 'Den Bot auf deinem Server einrichten',
		})
		.setContexts(InteractionContextType.Guild)
		.setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

	/**
	 * Sends the setup embed and select menu, then attaches the setup collector.
	 * @param client - The bot client instance.
	 * @param interaction - The slash command interaction, used to send the initial setup message.
	 * @param t - Translation function for localized UI text.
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
		await interaction.deferReply();

		const commandCaller = interaction.member;

		const { embed: setupEmbed, row: setupRow } = await this.createSetupMessage(client, interaction, t);

		const setupMessage = await interaction.editReply({
			embeds: [setupEmbed],
			components: [setupRow],
		});

		this.attachSetupCollector(client, t, setupMessage, commandCaller);
	}

	/**
	 * Builds the setup embed (showing current bot config for this guild) and the feature selection menu.
	 * @param client - The bot client instance, used to fetch guild settings.
	 * @param interaction - The interaction, used to read guild info and channel details.
	 * @param t - Translation function for localized UI text.
	 * @returns An object with `embed` and `row` ready to be sent as a message.
	 */
	private async createSetupMessage(
		client: ShiveronClient,
		interaction: Interaction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
	): Promise<{ embed: EmbedBuilder; row: ActionRowBuilder<StringSelectMenuBuilder> }> {
		const guildSettings = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
		const setupEmbed = new EmbedBuilder()
			.setTitle(t('command.setup.embed.title'))
			.setDescription(t('command.setup.embed.description'))
			.setThumbnail(client.user?.avatarURL() ?? null)
			.setColor('#46d8ef')
			.addFields({
				name: t('command.setup.embed.fields.basic_info.name'),
				value: t('command.setup.embed.fields.basic_info.value', {
					guildId: interaction.guildId,
					owner: await interaction.guild.fetchOwner(),
					creationDate: time(interaction.guild.createdAt),
					memberCount: interaction.guild.memberCount,
				}),
			})
			.setFooter({
				text: t('command.setup.embed.footer'),
				iconURL:
					'https://storage.ko-fi.com/cdn/useruploads/50954b12-e332-45c0-afe0-3791b0c16fb2_1285ef3e-fe79-41ec-af90-61f06180146f.png',
			});

		const currentConfigText = {
			name: t('command.setup.embed.fields.current_config.name'),
			value: '',
		};

		currentConfigText.value += t('command.setup.embed.fields.current_config.join_message');
		if (guildSettings.joinChannelId) {
			currentConfigText.value += t('command.setup.embed.fields.current_config.join_message_enabled', {
				message: guildSettings.joinMessage,
			});
		} else {
			currentConfigText.value += t('command.setup.embed.fields.current_config.disabled');
		}
		currentConfigText.value += t('command.setup.embed.fields.current_config.leave_message');
		if (guildSettings.leaveChannelId) {
			currentConfigText.value += t('command.setup.embed.fields.current_config.leave_message_enabled', {
				message: guildSettings.leaveMessage,
			});
		} else {
			currentConfigText.value += t('command.setup.embed.fields.current_config.disabled');
		}
		currentConfigText.value += t('command.setup.embed.fields.current_config.temp_voice');
		if (guildSettings.tempChannelId) {
			currentConfigText.value += t('command.setup.embed.fields.current_config.temp_voice_enabled', {
				channel: await interaction.guild.channels.fetch(guildSettings.tempChannelId),
			});
		} else {
			currentConfigText.value += t('command.setup.embed.fields.current_config.disabled');
		}
		currentConfigText.value += t('command.setup.embed.fields.current_config.max_warnings');
		if (guildSettings.maxWarnings) {
			currentConfigText.value += t('command.setup.embed.fields.current_config.max_warnings_enabled', {
				amount: guildSettings.maxWarnings,
			});
		} else {
			currentConfigText.value += t('command.setup.embed.fields.current_config.disabled');
		}
		currentConfigText.value += t('command.setup.embed.fields.current_config.lang', {
			language: guildSettings.lang,
		});
		currentConfigText.value += t('command.setup.embed.fields.current_config.auto_translate', {
			status: guildSettings.autoTranslate
				? t('command.setup.embed.fields.current_config.enabled')
				: t('command.setup.embed.fields.current_config.disabled'),
		});
		currentConfigText.value += t('command.setup.embed.fields.current_config.auto_translate_blacklist');
		currentConfigText.value += this.formatAutoTranslateBlacklist(guildSettings, t);
		currentConfigText.value += t('command.setup.embed.fields.current_config.boost_message');
		if (guildSettings.boostChannelId) {
			currentConfigText.value += t('command.setup.embed.fields.current_config.boost_message_enabled', {
				message: guildSettings.boostMessage,
			});
		} else {
			currentConfigText.value += t('command.setup.embed.fields.current_config.disabled');
		}
		currentConfigText.value += t('command.setup.embed.fields.current_config.ban_message');
		if (guildSettings.banChannelId) {
			currentConfigText.value += t('command.setup.embed.fields.current_config.ban_message_enabled', {
				message: guildSettings.banMessage,
			});
		} else {
			currentConfigText.value += t('command.setup.embed.fields.current_config.disabled');
		}

		setupEmbed.addFields(
			currentConfigText,
			{
				name: t('leveling.setup.title'),
				value: t('leveling.setup.summary', {
					state: t(guildSettings.levelingEnabled ? 'leveling.setup.enabled' : 'leveling.setup.disabled'),
					rewards: (await client.levelingService.getRewards(interaction.guildId)).length,
				}),
			},
			{
				name: t('activity_log.setup.title'),
				value: this.formatActivityLogRoutes(guildSettings, t),
			},
		);

		const setupSelect = new StringSelectMenuBuilder()
			.setCustomId('setup')
			.setPlaceholder(t('misc.generic_selection'))
			.setMinValues(0)
			.setMaxValues(1)
			.addOptions(
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.departure_message.label'))
					.setDescription(t('command.setup.select_menu.departure_message.description'))
					.setValue('departure'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.temp_voice.label'))
					.setDescription(t('command.setup.select_menu.temp_voice.description'))
					.setValue('temp_voice'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.max_warnings.label'))
					.setDescription(t('command.setup.select_menu.max_warnings.description'))
					.setValue('max_warnings'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.lang.label'))
					.setDescription(t('command.setup.select_menu.lang.description'))
					.setValue('lang'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.auto_translate.label'))
					.setDescription(t('command.setup.select_menu.auto_translate.description'))
					.setValue('auto_translate'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.boost_message.label'))
					.setDescription(t('command.setup.select_menu.boost_message.description'))
					.setValue('boost_message'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('leveling.setup.title'))
					.setDescription(t('leveling.setup.description'))
					.setValue('leveling'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('activity_log.setup.title'))
					.setDescription(t('activity_log.setup.description'))
					.setValue('activity_logs'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.select_menu.exit.label'))
					.setDescription(t('command.setup.select_menu.exit.description'))
					.setValue('exit'),
			);

		const setupRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(setupSelect);

		return { embed: setupEmbed, row: setupRow };
	}

	/**
	 * Attaches a string select menu collector to the setup message. Routes each selection to the appropriate feature configuration method and refreshes the setup view afterward.
	 * @param client - The bot client instance.
	 * @param t - Translation function for localized UI text.
	 * @param message - The setup message the collector is attached to.
	 * @param commandCaller - The GuildMember who initiated the setup command; used to restrict interaction access.
	 */
	private async attachSetupCollector(
		client: ShiveronClient,
		t: (path: string, vars?: Record<string, any>) => string,
		message: Message,
		commandCaller: GuildMember,
	): Promise<void> {
		const setupCollector = message.createMessageComponentCollector({
			componentType: ComponentType.StringSelect,
			filter: (i) => i.user.id == commandCaller.id,
			time: INTERACTION_TIMEOUT_MS,
		});

		setupCollector.on('end', async (_collected, reason) => {
			message.edit({ components: [] });
			if (reason == 'time') {
				message.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
			}
		});

		setupCollector.on('ignore', async (interaction) => {
			interaction.reply({
				content: t('misc.interaction_forbidden', { user: interaction.user }),
				flags: MessageFlags.Ephemeral,
			});
		});

		setupCollector.on('collect', async (interaction) => {
			const selected = interaction.values[0];
			if (!interaction.inCachedGuild() || !selected) {
				await interaction.reply({ content: t('error.command_failed'), flags: MessageFlags.Ephemeral });
				return;
			}
			setupCollector.stop('refresh');
			await interaction.deferReply(
				selected === 'activity_logs' || selected === 'leveling' ? { flags: MessageFlags.Ephemeral } : {},
			);

			switch (selected) {
				case 'departure':
					await this.processDepartureSetup(client, interaction, t, commandCaller);
					break;
				case 'temp_voice':
					await this.processTempVoiceSetup(client, interaction, t, commandCaller);
					break;
				case 'max_warnings':
					await this.processMaxWarningsSetup(client, interaction, t, commandCaller);
					break;
				case 'lang':
					await this.configureLanguage(client, interaction, t, commandCaller);
					break;
				case 'auto_translate':
					await this.processAutoTranslateSetup(client, interaction, t, commandCaller);
					break;
				case 'boost_message':
					await this.processBoostSetup(client, interaction, t, commandCaller);
					break;
				case 'activity_logs':
					await this.processActivityLogSetup(client, interaction, t);
					break;
				case 'leveling':
					await this.processLevelingSetup(client, interaction, t);
					break;
			}

			if (selected === 'exit') {
				await interaction.editReply({ content: t('command.setup.result.success_exit') });
				return;
			}
			await this.refreshSetup(client, interaction, commandCaller);
		});
	}

	/**
	 * Formats each activity log category with its current destination or disabled status.
	 * @param settings - Current guild settings.
	 * @param t - Translator bound to the administrator's language.
	 * @returns One line per category for display in the setup panel.
	 */
	private formatActivityLogRoutes(settings: GuildSettings, t: Translator): string {
		return activityLogCategories
			.map((category) => {
				const channel = settings[ACTIVITY_LOG_CHANNEL_SETTINGS[category]];
				return t('activity_log.setup.status', {
					category: t(`activity_log.category.${category}`),
					destination: channel ? `<#${channel}>` : t('activity_log.setup.disabled'),
				});
			})
			.join('\n');
	}

	/**
	 * Shows current log destinations and applies one change to all selected categories.
	 * @param client - Bot client providing settings and destination validation.
	 * @param interaction - Administrator's selection from the main setup panel.
	 * @param t - Translator bound to the administrator's language.
	 */
	private async processActivityLogSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: Translator,
	): Promise<void> {
		if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
			await interaction.editReply({ content: t('error.command_failed') });
			return;
		}
		try {
			const settings = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
			const menu = new StringSelectMenuBuilder()
				.setCustomId('activity_log_category')
				.setPlaceholder(t('activity_log.setup.category_prompt'))
				.setMaxValues(activityLogCategories.length)
				.addOptions(
					activityLogCategories.map((category) => ({
						label: t(`activity_log.category.${category}`),
						value: category,
					})),
				);
			const panel = await interaction.editReply({
				content: this.formatActivityLogRoutes(settings, t),
				components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
			});
			const selection = await panel
				.awaitMessageComponent({
					componentType: ComponentType.StringSelect,
					time: INTERACTION_TIMEOUT_MS,
					filter: (component) =>
						component.user.id === interaction.user.id && component.customId === menu.data.custom_id,
				})
				.catch(() => null);
			const categories = activityLogCategories.filter((category) => selection?.values.includes(category));
			if (!selection || !categories.length) {
				await interaction.editReply({ components: [] });
				return;
			}
			await selection.deferUpdate();

			const channelMenu = new ChannelSelectMenuBuilder()
				.setCustomId('activity_log_destination')
				.setPlaceholder(t('activity_log.setup.destination_prompt'))
				.addChannelTypes(ChannelType.GuildText);
			const disableId = 'activity_log_disable';
			const off = new ButtonBuilder()
				.setCustomId(disableId)
				.setLabel(t('command.setup.button.off'))
				.setStyle(ButtonStyle.Danger);
			const categoryNames = categories.map((category) => t(`activity_log.category.${category}`)).join(', ');
			const includesMessages = categories.includes('messages');
			await interaction.editReply({
				content: t(
					includesMessages ? 'activity_log.setup.configure_messages' : 'activity_log.setup.configure',
					{
						categories: categoryNames,
					},
				),
				components: [
					new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu),
					new ActionRowBuilder<ButtonBuilder>().addComponents(off),
				],
			});
			const destination = await panel
				.awaitMessageComponent({
					time: INTERACTION_TIMEOUT_MS,
					filter: (component) =>
						component.user.id === interaction.user.id &&
						(component.customId === channelMenu.data.custom_id || component.customId === disableId),
				})
				.catch(() => null);
			if (!destination) {
				await interaction.editReply({ components: [] });
				return;
			}
			await destination.deferUpdate();
			if (!destination.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
				await interaction.editReply({ content: t('error.command_failed'), components: [] });
				return;
			}
			const channelId = destination.isChannelSelectMenu() ? destination.values[0] : null;
			if (destination.isChannelSelectMenu()) {
				const channel = channelId ? interaction.guild.channels.cache.get(channelId) : undefined;
				if (categories.some((category) => !client.activityLogService.canSendTo(channel, category))) {
					await interaction.editReply({
						content: t(
							includesMessages
								? 'activity_log.setup.invalid_message_channel'
								: 'activity_log.setup.invalid_channel',
						),
						components: [],
					});
					return;
				}
			}
			const updated = await client.guildSettingsService.updateGuildSettings({
				guildId: interaction.guildId,
				...Object.fromEntries(
					categories.map((category) => [ACTIVITY_LOG_CHANNEL_SETTINGS[category], channelId ?? null]),
				),
			});
			await interaction.editReply({
				content: updated
					? t('activity_log.setup.saved', {
							categories: categoryNames,
							destination: channelId ? `<#${channelId}>` : t('activity_log.setup.disabled'),
						})
					: t('error.command_failed'),
				components: [],
			});
		} catch {
			client.logger.warn(`Could not configure activity logging in guild ${interaction.guildId}.`);
			await interaction.editReply({ content: t('error.command_failed'), components: [] }).catch(() => undefined);
		}
	}

	/**
	 * Describes the leveling configuration in the administrator's language.
	 * @param settings - Current guild settings.
	 * @param rewards - The server's reward roles, lowest level first.
	 * @param t - Translator bound to the administrator's language.
	 * @returns The multi-line status shown above the leveling actions.
	 */
	private formatLevelingStatus(settings: GuildSettings, rewards: readonly LevelRewardRow[], t: Translator): string {
		const announcements =
			settings.levelUpMode === 'channel' && settings.levelUpChannelId
				? t('leveling.setup.announcements.channel', { channel: `<#${settings.levelUpChannelId}>` })
				: t(`leveling.setup.announcements.${settings.levelUpMode === 'off' ? 'off' : 'active'}`);
		return t('leveling.setup.status', {
			state: t(settings.levelingEnabled ? 'leveling.setup.enabled' : 'leveling.setup.disabled'),
			announcements,
			stacking: t(
				settings.levelRewardsStack ? 'leveling.setup.stacking.stack' : 'leveling.setup.stacking.replace',
			),
			rewards: rewards.length
				? rewards
						.map(({ level, roleId }) => t('leveling.setup.reward_line', { level, role: `<@&${roleId}>` }))
						.join('\n')
				: t('leveling.setup.rewards_none'),
		});
	}

	/**
	 * Shows the leveling configuration and applies one change chosen by the administrator: switching leveling or reward stacking, choosing where announcements go, or adding or removing a reward role.
	 * @param client - Bot client providing settings and the leveling service.
	 * @param interaction - Administrator's selection from the main setup panel.
	 * @param t - Translator bound to the administrator's language.
	 */
	private async processLevelingSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: Translator,
	): Promise<void> {
		if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
			await interaction.editReply({ content: t('error.command_failed') });
			return;
		}
		try {
			const settings = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
			const rewards = await client.levelingService.getRewards(interaction.guildId);
			const actions = [
				['toggle', settings.levelingEnabled ? 'disable' : 'enable'],
				['announcements', 'announcements'],
				['stacking', settings.levelRewardsStack ? 'replace' : 'stack'],
				['add_reward', 'add_reward'],
				...(rewards.length ? [['remove_reward', 'remove_reward']] : []),
			] as const;
			const menu = new StringSelectMenuBuilder()
				.setCustomId('leveling_action')
				.setPlaceholder(t('leveling.setup.action_prompt'))
				.addOptions(actions.map(([value, label]) => ({ label: t(`leveling.setup.action.${label}`), value })));
			const panel = await interaction.editReply({
				content: this.formatLevelingStatus(settings, rewards, t),
				components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
			});
			const selection = await panel
				.awaitMessageComponent({
					componentType: ComponentType.StringSelect,
					time: INTERACTION_TIMEOUT_MS,
					filter: (component) =>
						component.user.id === interaction.user.id && component.customId === menu.data.custom_id,
				})
				.catch(() => null);
			const action = selection?.values[0];
			if (!selection || !action) {
				await interaction.editReply({ components: [] });
				return;
			}
			if (!selection.memberPermissions.has(PermissionFlagsBits.Administrator)) {
				await selection.deferUpdate();
				await interaction.editReply({ content: t('error.command_failed'), components: [] });
				return;
			}

			if (action === 'add_reward') {
				await this.addLevelReward(client, interaction, selection, rewards, t);
				return;
			}
			await selection.deferUpdate();
			if (action === 'toggle' || action === 'stacking') {
				const patch =
					action === 'toggle'
						? { levelingEnabled: !settings.levelingEnabled }
						: { levelRewardsStack: !settings.levelRewardsStack };
				await this.saveLevelingSettings(client, interaction, patch, t);
			} else if (action === 'announcements') {
				await this.configureLevelUpAnnouncements(client, interaction, t);
			} else if (action === 'remove_reward') {
				await this.removeLevelReward(client, interaction, rewards, t);
			}
		} catch (error) {
			client.logger.warn(`Could not configure leveling in guild ${interaction.guildId}: ${error}`);
			await interaction.editReply({ content: t('error.command_failed'), components: [] }).catch(() => undefined);
		}
	}

	/**
	 * Writes leveling settings and confirms with the resulting configuration.
	 * @param client - Bot client providing settings and the leveling service.
	 * @param interaction - Administrator's selection from the main setup panel.
	 * @param patch - The settings to change.
	 * @param t - Translator bound to the administrator's language.
	 */
	private async saveLevelingSettings(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		patch: Partial<
			Pick<GuildSettings, 'levelingEnabled' | 'levelRewardsStack' | 'levelUpMode' | 'levelUpChannelId'>
		>,
		t: Translator,
	): Promise<void> {
		const updated = await client.guildSettingsService.updateGuildSettings({
			guildId: interaction.guildId,
			...patch,
		});
		if (!updated) {
			await interaction.editReply({ content: t('error.command_failed'), components: [] });
			return;
		}
		const rewards = await client.levelingService.getRewards(interaction.guildId);
		await interaction.editReply({
			content: `${t('leveling.setup.saved')}\n${this.formatLevelingStatus(updated, rewards, t)}`,
			components: [],
		});
	}

	/**
	 * Lets the administrator send level-up announcements to a chosen channel, to the channel where the member was active, or nowhere.
	 * @param client - Bot client providing settings and the leveling service.
	 * @param interaction - Administrator's selection from the main setup panel.
	 * @param t - Translator bound to the administrator's language.
	 */
	private async configureLevelUpAnnouncements(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: Translator,
	): Promise<void> {
		const channelMenu = new ChannelSelectMenuBuilder()
			.setCustomId('leveling_announcement_channel')
			.setPlaceholder(t('leveling.setup.channel_prompt'))
			.addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
		const activeId = 'leveling_announcement_active';
		const activeButton = new ButtonBuilder()
			.setCustomId(activeId)
			.setLabel(t('leveling.setup.button.active'))
			.setStyle(ButtonStyle.Primary);
		const offButton = new ButtonBuilder()
			.setCustomId('leveling_announcement_off')
			.setLabel(t('command.setup.button.off'))
			.setStyle(ButtonStyle.Danger);
		const panel = await interaction.editReply({
			content: t('leveling.setup.announcement_prompt'),
			components: [
				new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelMenu),
				new ActionRowBuilder<ButtonBuilder>().addComponents(activeButton, offButton),
			],
		});
		const choice = await panel
			.awaitMessageComponent({
				time: INTERACTION_TIMEOUT_MS,
				filter: (component) => component.user.id === interaction.user.id,
			})
			.catch(() => null);
		if (!choice) {
			await interaction.editReply({ components: [] });
			return;
		}
		await choice.deferUpdate();
		if (!choice.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
			await interaction.editReply({ content: t('error.command_failed'), components: [] });
			return;
		}
		if (choice.isChannelSelectMenu()) {
			const channel = choice.values[0] ? interaction.guild.channels.cache.get(choice.values[0]) : undefined;
			const me = interaction.guild.members.me;
			const sendable = Boolean(
				channel &&
				me &&
				channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]),
			);
			if (!channel || !sendable) {
				await interaction.editReply({ content: t('leveling.setup.invalid_channel'), components: [] });
				return;
			}
			await this.saveLevelingSettings(
				client,
				interaction,
				{ levelUpMode: 'channel', levelUpChannelId: channel.id },
				t,
			);
			return;
		}
		const mode = choice.customId === activeId ? 'active' : 'off';
		await this.saveLevelingSettings(client, interaction, { levelUpMode: mode, levelUpChannelId: null }, t);
	}

	/**
	 * Asks for a role, then for the level that grants it, and stores the reward. The role must be assignable by the bot, so a reward that could never be granted is refused up front.
	 * @param client - Bot client providing settings and the leveling service.
	 * @param interaction - Administrator's selection from the main setup panel.
	 * @param action - The component interaction that chose to add a reward; the role prompt replaces its message.
	 * @param rewards - The rewards that exist before this one.
	 * @param t - Translator bound to the administrator's language.
	 */
	private async addLevelReward(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		action: MessageComponentInteraction,
		rewards: readonly LevelRewardRow[],
		t: Translator,
	): Promise<void> {
		const roleMenu = new RoleSelectMenuBuilder()
			.setCustomId('leveling_reward_role')
			.setPlaceholder(t('leveling.setup.role_prompt'));
		await action.update({
			content: t('leveling.setup.reward_role_prompt'),
			components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleMenu)],
		});
		const roleChoice = await interaction
			.fetchReply()
			.then((reply) =>
				reply.awaitMessageComponent({
					componentType: ComponentType.RoleSelect,
					time: INTERACTION_TIMEOUT_MS,
					filter: (component) =>
						component.user.id === interaction.user.id && component.customId === roleMenu.data.custom_id,
				}),
			)
			.catch(() => null);
		const roleId = roleChoice?.values[0];
		if (!roleChoice || !roleId) {
			await interaction.editReply({ components: [] });
			return;
		}

		const levelInput = new TextInputBuilder()
			.setCustomId('level')
			.setLabel(t('leveling.setup.level_label', { max: LEVELING_MAX_REWARD_LEVEL }))
			.setStyle(TextInputStyle.Short)
			.setRequired(true);
		const modal = new ModalBuilder()
			.setCustomId('leveling_reward_level')
			.setTitle(t('leveling.setup.level_title'))
			.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(levelInput));
		await roleChoice.showModal(modal);
		const submitted = await roleChoice
			.awaitModalSubmit({
				time: INTERACTION_TIMEOUT_MS,
				filter: (submission) =>
					submission.user.id === interaction.user.id && submission.customId === modal.data.custom_id,
			})
			.catch(() => null);
		if (!submitted) {
			await interaction.editReply({ components: [] });
			return;
		}
		await submitted.deferUpdate();
		if (!submitted.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
			await interaction.editReply({ content: t('error.command_failed'), components: [] });
			return;
		}

		const text = submitted.fields.getTextInputValue('level').trim();
		const level = Number(text);
		if (!/^\d+$/.test(text) || level < 1 || level > LEVELING_MAX_REWARD_LEVEL) {
			await interaction.editReply({
				content: t('leveling.setup.invalid_level', { max: LEVELING_MAX_REWARD_LEVEL }),
				components: [],
			});
			return;
		}
		const role = interaction.guild.roles.cache.get(roleId);
		const me = interaction.guild.members.me;
		if (!role || role.managed || role.id === interaction.guildId) {
			await interaction.editReply({ content: t('leveling.setup.invalid_role'), components: [] });
			return;
		}
		if (!me || role.comparePositionTo(me.roles.highest) >= 0) {
			await interaction.editReply({
				content: t('leveling.setup.role_too_high', { role: role.toString() }),
				components: [],
			});
			return;
		}
		if (rewards.length >= LEVELING_MAX_REWARDS && !rewards.some((reward) => reward.level === level)) {
			await interaction.editReply({
				content: t('leveling.setup.too_many_rewards', { max: LEVELING_MAX_REWARDS }),
				components: [],
			});
			return;
		}
		await client.levelingService.setReward(interaction.guildId, level, role.id);
		await interaction.editReply({
			content: t('leveling.setup.reward_saved', { level, role: role.toString() }),
			components: [],
		});
	}

	/**
	 * Lists the configured rewards and removes the one the administrator picks. Members keep roles they already hold.
	 * @param client - Bot client providing the leveling service.
	 * @param interaction - Administrator's selection from the main setup panel.
	 * @param rewards - The configured rewards, at most one select menu's worth.
	 * @param t - Translator bound to the administrator's language.
	 */
	private async removeLevelReward(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		rewards: readonly LevelRewardRow[],
		t: Translator,
	): Promise<void> {
		const menu = new StringSelectMenuBuilder()
			.setCustomId('leveling_reward_remove')
			.setPlaceholder(t('leveling.setup.remove_prompt'))
			.addOptions(
				rewards.slice(0, LEVELING_MAX_REWARDS).map(({ level, roleId }) => ({
					label: t('leveling.setup.remove_option', {
						level,
						role: interaction.guild.roles.cache.get(roleId)?.name ?? roleId,
					}),
					value: String(level),
				})),
			);
		const panel = await interaction.editReply({
			content: t('leveling.setup.remove_prompt'),
			components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
		});
		const choice = await panel
			.awaitMessageComponent({
				componentType: ComponentType.StringSelect,
				time: INTERACTION_TIMEOUT_MS,
				filter: (component) =>
					component.user.id === interaction.user.id && component.customId === menu.data.custom_id,
			})
			.catch(() => null);
		const level = Number(choice?.values[0]);
		if (!choice || !Number.isInteger(level)) {
			await interaction.editReply({ components: [] });
			return;
		}
		await choice.deferUpdate();
		if (!choice.memberPermissions.has(PermissionFlagsBits.Administrator)) {
			await interaction.editReply({ content: t('error.command_failed'), components: [] });
			return;
		}
		const removed = await client.levelingService.removeReward(interaction.guildId, level);
		await interaction.editReply({
			content: t(removed ? 'leveling.setup.reward_removed' : 'error.command_failed', { level }),
			components: [],
		});
	}

	/**
	 * Handles the departure message setup flow. If departure is already configured, offers the user a choice to reconfigure or disable it; otherwise goes directly to configuration.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction that triggered this flow.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async processDepartureSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (await client.guildSettingsService.isDepartureOn(interaction.guildId)) {
			const configureButton = new ButtonBuilder()
				.setCustomId('configure')
				.setLabel(t('command.setup.button.configure'))
				.setEmoji('🔧')
				.setStyle(ButtonStyle.Primary);
			const turnOffButton = new ButtonBuilder()
				.setCustomId('off')
				.setLabel(t('command.setup.button.off'))
				.setEmoji('❌')
				.setStyle(ButtonStyle.Danger);
			const managementRow = new ActionRowBuilder<ButtonBuilder>().addComponents([configureButton, turnOffButton]);

			const managementMessage = await interaction.editReply({
				content: t('command.setup.prompt.feature_action', {
					feature: t('command.setup.feature.departure_message'),
				}),
				components: [managementRow],
			});

			const managementResult = await awaitAuthorizedComponentInteraction(
				managementMessage,
				commandCaller.id,
				ComponentType.Button,
			);

			if (!managementResult) {
				await managementMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
				return;
			}
			await managementResult.deferReply();

			if (managementResult.customId == 'off') {
				const updatedSettings = await client.guildSettingsService.updateGuildSettings({
					guildId: interaction.guildId,
					joinChannelId: null,
					joinMessage: null,
					leaveChannelId: null,
					leaveMessage: null,
					banChannelId: null,
					banMessage: null,
				});

				if (updatedSettings) {
					managementResult.editReply({
						content: t('command.setup.result.success_disable', {
							feature: t('command.setup.feature.departure_message'),
						}),
					});
				} else {
					managementResult.editReply({
						content: t('command.setup.result.error_generic', {
							feature: t('command.setup.feature.departure_message'),
						}),
					});
				}
			} else {
				await this.configureDepartureMessages(client, managementResult, t, commandCaller);
			}
			return;
		}
		await this.configureDepartureMessages(client, interaction, t, commandCaller);
	}

	/**
	 * Handles the temp voice setup flow. If temp voice is already configured, offers the user a choice to reconfigure or disable it; otherwise goes directly to configuration.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction that triggered this flow.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async processTempVoiceSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (await client.guildSettingsService.isTempVoiceOn(interaction.guildId)) {
			const configureButton = new ButtonBuilder()
				.setCustomId('configure')
				.setLabel(t('command.setup.button.configure'))
				.setEmoji('🔧')
				.setStyle(ButtonStyle.Primary);
			const turnOffButton = new ButtonBuilder()
				.setCustomId('off')
				.setLabel(t('command.setup.button.off'))
				.setEmoji('❌')
				.setStyle(ButtonStyle.Danger);
			const managementRow = new ActionRowBuilder<ButtonBuilder>().addComponents([configureButton, turnOffButton]);

			const managementMessage = await interaction.editReply({
				content: t('command.setup.prompt.feature_action', { feature: t('command.setup.feature.temp_voice') }),
				components: [managementRow],
			});

			const managementResult = await awaitAuthorizedComponentInteraction(
				managementMessage,
				commandCaller.id,
				ComponentType.Button,
			);

			if (!managementResult) {
				await managementMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
				return;
			}
			await managementResult.deferReply();

			if (managementResult.customId == 'off') {
				const updatedSettings = await client.guildSettingsService.updateGuildSettings({
					guildId: interaction.guildId,
					tempChannelId: null,
				});

				if (updatedSettings) {
					managementResult.editReply({
						content: t('command.setup.result.success_disable', {
							feature: t('command.setup.feature.temp_voice'),
						}),
					});
				} else {
					managementResult.editReply({
						content: t('command.setup.error_generic', {
							feature: t('command.setup.feature.temp_voice'),
						}),
					});
				}
			} else {
				await this.configureTempVoiceChannels(client, managementResult, t, commandCaller);
			}
			return;
		}
		await this.configureTempVoiceChannels(client, interaction, t, commandCaller);
	}

	/**
	 * Handles the max warnings setup flow. If max warnings is already configured, offers the user a choice to reconfigure or disable it; otherwise goes directly to configuration.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction that triggered this flow.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async processMaxWarningsSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (await client.guildSettingsService.isMaxWarningsOn(interaction.guildId)) {
			const configureButton = new ButtonBuilder()
				.setCustomId('configure')
				.setLabel(t('command.setup.button.configure'))
				.setEmoji('🔧')
				.setStyle(ButtonStyle.Primary);
			const turnOffButton = new ButtonBuilder()
				.setCustomId('off')
				.setLabel(t('command.setup.button.off'))
				.setEmoji('❌')
				.setStyle(ButtonStyle.Danger);
			const managementRow = new ActionRowBuilder<ButtonBuilder>().addComponents([configureButton, turnOffButton]);

			const managementMessage = await interaction.editReply({
				content: t('command.setup.prompt.feature_action', { feature: t('command.setup.feature.max_warnings') }),
				components: [managementRow],
			});

			const managementResult = await awaitAuthorizedComponentInteraction(
				managementMessage,
				commandCaller.id,
				ComponentType.Button,
			);

			if (!managementResult) {
				await managementMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
				return;
			}
			await managementResult.deferReply();

			if (managementResult.customId == 'off') {
				const updatedSettings = await client.guildSettingsService.updateGuildSettings({
					guildId: interaction.guildId,
					maxWarnings: null,
				});

				if (updatedSettings) {
					managementResult.editReply({
						content: t('command.setup.result.success_disable', {
							feature: t('command.setup.feature.max_warnings'),
						}),
					});
				} else {
					managementResult.editReply({
						content: t('command.setup.error_generic', {
							feature: t('command.setup.feature.max_warnings'),
						}),
					});
				}
			} else {
				await this.configureMaxWarnings(client, managementResult, t, commandCaller);
			}
			return;
		}
		await this.configureMaxWarnings(client, interaction, t, commandCaller);
	}

	/**
	 * Handles the auto-translation setup flow. If auto-translation is already enabled, offers the user a choice to reconfigure or disable it; otherwise enables it directly.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction that triggered this flow.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async processAutoTranslateSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (await client.guildSettingsService.isAutoTranslateOn(interaction.guildId)) {
			const configureButton = new ButtonBuilder()
				.setCustomId('configure')
				.setLabel(t('command.setup.button.configure'))
				.setEmoji('🔧')
				.setStyle(ButtonStyle.Primary);
			const turnOffButton = new ButtonBuilder()
				.setCustomId('off')
				.setLabel(t('command.setup.button.off'))
				.setEmoji('❌')
				.setStyle(ButtonStyle.Danger);
			const managementRow = new ActionRowBuilder<ButtonBuilder>().addComponents([configureButton, turnOffButton]);

			const managementMessage = await interaction.editReply({
				content: t('command.setup.prompt.feature_action', {
					feature: t('command.setup.feature.auto_translate'),
				}),
				components: [managementRow],
			});
			const managementResult = await awaitAuthorizedComponentInteraction(
				managementMessage,
				commandCaller.id,
				ComponentType.Button,
			);

			if (!managementResult) {
				await managementMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
				return;
			}
			await managementResult.deferReply();

			if (managementResult.customId === 'off') {
				const updatedSettings = await client.guildSettingsService.updateGuildSettings({
					guildId: interaction.guildId,
					autoTranslate: false,
				});

				if (updatedSettings) {
					managementResult.editReply({
						content: t('command.setup.result.success_disable', {
							feature: t('command.setup.feature.auto_translate'),
						}),
					});
				} else {
					managementResult.editReply({
						content: t('command.setup.result.error_generic', {
							feature: t('command.setup.feature.auto_translate'),
						}),
					});
				}
			} else {
				await this.configureAutoTranslate(client, managementResult, t, commandCaller);
			}
			return;
		}
		await this.configureAutoTranslate(client, interaction, t, commandCaller);
	}

	/**
	 * Handles the boost message setup flow. If boost is already configured, offers the user a choice to reconfigure or disable it; otherwise goes directly to configuration.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction that triggered this flow.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async processBoostSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (await client.guildSettingsService.isBoostOn(interaction.guildId)) {
			const configureButton = new ButtonBuilder()
				.setCustomId('configure')
				.setLabel(t('command.setup.button.configure'))
				.setEmoji('🔧')
				.setStyle(ButtonStyle.Primary);
			const turnOffButton = new ButtonBuilder()
				.setCustomId('off')
				.setLabel(t('command.setup.button.off'))
				.setEmoji('❌')
				.setStyle(ButtonStyle.Danger);
			const managementRow = new ActionRowBuilder<ButtonBuilder>().addComponents([configureButton, turnOffButton]);

			const managementMessage = await interaction.editReply({
				content: t('command.setup.prompt.feature_action', {
					feature: t('command.setup.feature.boost_message'),
				}),
				components: [managementRow],
			});

			const managementResult = await awaitAuthorizedComponentInteraction(
				managementMessage,
				commandCaller.id,
				ComponentType.Button,
			);

			if (!managementResult) {
				await managementMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
				return;
			}
			await managementResult.deferReply();

			if (managementResult.customId == 'off') {
				const updatedSettings = await client.guildSettingsService.updateGuildSettings({
					guildId: interaction.guildId,
					boostChannelId: null,
					boostMessage: null,
				});

				if (updatedSettings) {
					managementResult.editReply({
						content: t('command.setup.result.success_disable', {
							feature: t('command.setup.feature.boost_message'),
						}),
					});
				} else {
					managementResult.editReply({
						content: t('command.setup.result.error_generic', {
							feature: t('command.setup.feature.boost_message'),
						}),
					});
				}
			} else {
				await this.configureBoostMessage(client, managementResult, t, commandCaller);
			}
			return;
		}
		await this.configureBoostMessage(client, interaction, t, commandCaller);
	}

	/**
	 * Shows a language selection menu and saves the chosen locale to the guild's settings.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction that triggered this flow.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async configureLanguage(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		const languageSelect = new StringSelectMenuBuilder()
			.setCustomId('language')
			.setPlaceholder(t('misc.generic_selection'))
			.setMinValues(0)
			.setMaxValues(1)
			.addOptions(
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.lang_picker.en'))
					.setValue('en')
					.setEmoji('🇺🇸'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.lang_picker.fr'))
					.setValue('fr')
					.setEmoji('🇫🇷'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('command.setup.lang_picker.de'))
					.setValue('de')
					.setEmoji('🇩🇪'),
			);

		const languageRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(languageSelect);

		const languageMessage = await interaction.editReply({
			content: t('command.setup.prompt.select_language'),
			components: [languageRow],
		});

		const languageSelected = (await awaitAuthorizedComponentInteraction(
			languageMessage,
			commandCaller.id,
			ComponentType.StringSelect,
		)) as StringSelectMenuInteraction;

		const locale = languageSelected?.values[0];
		if (!languageSelected || !locale) {
			languageMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
		} else {
			await languageSelected.deferReply();

			const updatedSettings = await client.guildSettingsService.updateGuildSettings({
				guildId: interaction.guildId,
				lang: locale,
			});

			if (updatedSettings) {
				languageSelected.editReply({
					content: t('command.setup.result.success_enable_lang', { language: locale }),
				});
			} else {
				languageSelected.editReply({
					content: t('command.setup.result.error_generic', { action: t('command.setup.feature.lang') }),
				});
			}
		}
	}

	/**
	 * Guides the user through setting up a join or leave message: picks the message type (join/leave), selects a target channel, then awaits a text message from the user to use as the template.
	 * @param client - The bot client instance.
	 * @param interaction - The component interaction that triggered this configuration step.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to filter awaited messages.
	 */
	private async configureDepartureMessages(
		client: ShiveronClient,
		interaction: MessageComponentInteraction,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (!interaction.inGuild()) {
			throw new Error('Setup configuration requires a guild.');
		}
		const joinButton = new ButtonBuilder()
			.setCustomId('join')
			.setLabel(t('command.setup.button.join'))
			.setEmoji('📥')
			.setStyle(ButtonStyle.Success);
		const leaveButton = new ButtonBuilder()
			.setCustomId('leave')
			.setLabel(t('command.setup.button.leave'))
			.setEmoji('📤')
			.setStyle(ButtonStyle.Danger);
		const banButton = new ButtonBuilder()
			.setCustomId('ban')
			.setLabel(t('command.setup.button.ban'))
			.setEmoji('🔨')
			.setStyle(ButtonStyle.Secondary);
		const departureRow = new ActionRowBuilder<ButtonBuilder>().addComponents([joinButton, leaveButton, banButton]);

		const departureMessage = await interaction.editReply({
			content: t('command.setup.prompt.edit_type'),
			components: [departureRow],
		});

		const departurePressed = await awaitAuthorizedComponentInteraction(
			departureMessage,
			commandCaller.id,
			ComponentType.Button,
		);

		if (!departurePressed) {
			departureMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
		} else {
			await departurePressed.deferReply();

			const action = departurePressed.customId;
			const channelSelection = new ChannelSelectMenuBuilder()
				.setCustomId('departure_channel')
				.setMinValues(1)
				.setMaxValues(1)
				.setPlaceholder(t('misc.channel_selection'))
				.addChannelTypes(ChannelType.GuildText);

			const channelSelectionRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
				channelSelection,
			);

			const channelSelectionMessage = await departurePressed.editReply({
				content: t('command.setup.prompt.select_channel', { action: t('command.setup.button.' + action) }),
				components: [channelSelectionRow],
			});

			const channelSelected = (await awaitAuthorizedComponentInteraction(
				channelSelectionMessage,
				commandCaller.id,
				ComponentType.ChannelSelect,
			)) as ChannelSelectMenuInteraction;

			const channelId = channelSelected?.values[0];
			if (!channelSelected || !channelId) {
				departureMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
			} else {
				await channelSelected.deferReply();

				const channel = interaction.channel;

				if (channel instanceof TextChannel) {
					const messagePromptKey =
						action == 'ban'
							? 'command.setup.prompt.enter_message_without_member_count'
							: 'command.setup.prompt.enter_message';
					const newMessageQuestion = await channelSelected.editReply({
						content: t(messagePromptKey, { action: t('command.setup.button.' + action) }),
					});

					const newMessage = await awaitAuthorizedMessage(channel, commandCaller.id);

					if (!newMessage) {
						newMessageQuestion.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
						return;
					}

					let updatedSettings: GuildSettings | null;

					if (action == 'join') {
						updatedSettings = await client.guildSettingsService.updateGuildSettings({
							guildId: interaction.guildId,
							joinChannelId: channelId,
							joinMessage: newMessage.content,
						});
					} else if (action == 'leave') {
						updatedSettings = await client.guildSettingsService.updateGuildSettings({
							guildId: interaction.guildId,
							leaveChannelId: channelId,
							leaveMessage: newMessage.content,
						});
					} else {
						updatedSettings = await client.guildSettingsService.updateGuildSettings({
							guildId: interaction.guildId,
							banChannelId: channelId,
							banMessage: newMessage.content,
						});
					}

					if (updatedSettings) {
						newMessage.reply({
							content: t('command.setup.result.success_enable_message', {
								action: t('command.setup.button.' + action),
								message: newMessage.content,
							}),
						});
					} else {
						newMessage.reply({
							content: t('command.setup.result.error_generic', {
								action: t('command.setup.feature.departure_message'),
							}),
						});
					}
				}
			}
		}
	}

	/**
	 * Guides the user through selecting a voice channel to use as the temp voice creation trigger channel.
	 * @param client - The bot client instance.
	 * @param interaction - The component interaction that triggered this configuration step.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async configureTempVoiceChannels(
		client: ShiveronClient,
		interaction: MessageComponentInteraction,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (!interaction.inGuild()) {
			throw new Error('Setup configuration requires a guild.');
		}
		const channelSelection = new ChannelSelectMenuBuilder()
			.setCustomId('departure_channel')
			.setMinValues(1)
			.setMaxValues(1)
			.setPlaceholder(t('misc.channel_selection'))
			.addChannelTypes(ChannelType.GuildVoice);

		const channelSelectionRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelection);

		const channelSelectionMessage = await interaction.editReply({
			content: t('command.setup.prompt.temp_voice_channel'),
			components: [channelSelectionRow],
		});

		const channelSelected = (await awaitAuthorizedComponentInteraction(
			channelSelectionMessage,
			commandCaller.id,
			ComponentType.ChannelSelect,
		)) as ChannelSelectMenuInteraction;

		const channelId = channelSelected?.values[0];
		if (!channelSelected || !channelId) {
			await channelSelectionMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
		} else {
			await channelSelected.deferReply();

			const updatedSettings = await client.guildSettingsService.updateGuildSettings({
				guildId: interaction.guildId,
				tempChannelId: channelId,
			});

			if (updatedSettings) {
				await channelSelected.editReply({
					content: t('command.setup.result.success_enable_temp_voice', {
						channel: channelId,
					}),
				});
			} else {
				await channelSelected.editReply({
					content: t('command.setup.result.error_generic', { action: t('command.setup.button.temp_voice') }),
				});
			}
		}
	}

	/**
	 * Awaits a numeric message from the user to set as the max warnings threshold before an auto-ban.
	 * @param client - The bot client instance.
	 * @param interaction - The component interaction that triggered this configuration step.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to filter awaited messages.
	 */
	private async configureMaxWarnings(
		client: ShiveronClient,
		interaction: MessageComponentInteraction,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (!interaction.inGuild()) {
			throw new Error('Setup configuration requires a guild.');
		}
		const channel = interaction.channel;

		if (channel instanceof TextChannel) {
			const newNbWarningsQuestion = await interaction.editReply({
				content: t('command.setup.prompt.auto_ban_count'),
			});

			const answer = await awaitAuthorizedMessage(channel, commandCaller.id);

			if (!answer) {
				await newNbWarningsQuestion.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
			} else if (!isNaN(Number(answer.content))) {
				const newNbWarnings = parseFloat(answer.content);

				const updatedSettings = await client.guildSettingsService.updateGuildSettings({
					guildId: interaction.guildId,
					maxWarnings: newNbWarnings,
				});

				if (updatedSettings) {
					await answer.reply({
						content: t('command.setup.result.success_enable_max_warnings', { amount: newNbWarnings }),
					});
				} else {
					await answer.reply({
						content: t('command.setup.result.error_generic', {
							action: t('command.setup.button.max_warnings'),
						}),
					});
				}
			}
		}
	}

	/**
	 * Enables auto-translation for the guild and prompts for the blacklist: channels first, then users and roles. Nothing is saved unless both prompts are answered, so a timeout leaves the previous blacklist intact.
	 * @param client - The bot client instance.
	 * @param interaction - The component interaction that triggered this configuration step.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to restrict interaction access.
	 */
	private async configureAutoTranslate(
		client: ShiveronClient,
		interaction: MessageComponentInteraction,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (!interaction.inGuild()) {
			throw new Error('Setup configuration requires a guild.');
		}
		const currentSettings = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
		const currentBlacklistText = this.formatAutoTranslateBlacklist(currentSettings, t);

		const channelSelection = new ChannelSelectMenuBuilder()
			.setCustomId('auto_translate_blacklist')
			.setMinValues(0)
			.setMaxValues(25)
			.setPlaceholder(t('misc.channel_selection'))
			.addChannelTypes(ChannelType.GuildText)
			.setDefaultChannels(currentSettings.autoTranslateBlacklist ?? []);

		const channelSelectionRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelection);

		const blacklistMessage = await interaction.editReply({
			content: t('command.setup.prompt.auto_translate_blacklist', { current: currentBlacklistText }),
			components: [channelSelectionRow],
		});

		const channelSelected = (await awaitAuthorizedComponentInteraction(
			blacklistMessage,
			commandCaller.id,
			ComponentType.ChannelSelect,
		)) as ChannelSelectMenuInteraction;

		if (!channelSelected) {
			blacklistMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
			return;
		}

		await channelSelected.deferReply();

		const mentionableSelection = new MentionableSelectMenuBuilder()
			.setCustomId('auto_translate_member_blacklist')
			.setMinValues(0)
			.setMaxValues(25)
			.setPlaceholder(t('misc.mentionable_selection'))
			.addDefaultUsers(currentSettings.autoTranslateUserBlacklist ?? [])
			.addDefaultRoles(currentSettings.autoTranslateRoleBlacklist ?? []);

		const mentionableSelectionRow = new ActionRowBuilder<MentionableSelectMenuBuilder>().addComponents(
			mentionableSelection,
		);

		const memberBlacklistMessage = await channelSelected.editReply({
			content: t('command.setup.prompt.auto_translate_member_blacklist'),
			components: [mentionableSelectionRow],
		});

		const mentionableSelected = (await awaitAuthorizedComponentInteraction(
			memberBlacklistMessage,
			commandCaller.id,
			ComponentType.MentionableSelect,
		)) as MentionableSelectMenuInteraction;

		if (!mentionableSelected) {
			memberBlacklistMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
			return;
		}

		await mentionableSelected.deferReply();

		const selectedChannels = channelSelected.values;
		const selectedUsers = [...mentionableSelected.users.keys()];
		const selectedRoles = [...mentionableSelected.roles.keys()];
		const updatedSettings = await client.guildSettingsService.updateGuildSettings({
			guildId: interaction.guildId,
			autoTranslate: true,
			autoTranslateBlacklist: selectedChannels.length > 0 ? selectedChannels : null,
			autoTranslateUserBlacklist: selectedUsers.length > 0 ? selectedUsers : null,
			autoTranslateRoleBlacklist: selectedRoles.length > 0 ? selectedRoles : null,
		});

		if (!updatedSettings) {
			mentionableSelected.editReply({
				content: t('command.setup.result.error_generic', {
					feature: t('command.setup.feature.auto_translate'),
				}),
			});
			return;
		}

		if (selectedChannels.length + selectedUsers.length + selectedRoles.length > 0) {
			mentionableSelected.editReply({
				content: t('command.setup.result.success_enable_auto_translate_blacklist', {
					channels: selectedChannels.length,
					users: selectedUsers.length,
					roles: selectedRoles.length,
				}),
			});
		} else {
			mentionableSelected.editReply({ content: t('command.setup.result.success_enable_auto_translate') });
		}
	}

	/**
	 * Lists every blacklisted channel, user and role as mentions, for the setup embed and the blacklist prompt.
	 * @param guildSettings - The guild settings holding the three auto-translation blacklists.
	 * @param t - Translation function for localized UI text.
	 * @returns The mentions joined by commas, or the localized "none" label when all three lists are empty.
	 */
	private formatAutoTranslateBlacklist(
		guildSettings: GuildSettings,
		t: (path: string, vars?: Record<string, any>) => string,
	): string {
		const mentions = [
			...(guildSettings.autoTranslateBlacklist ?? []).map((id) => `<#${id}>`),
			...(guildSettings.autoTranslateUserBlacklist ?? []).map((id) => `<@${id}>`),
			...(guildSettings.autoTranslateRoleBlacklist ?? []).map((id) => `<@&${id}>`),
		];

		return mentions.length > 0
			? mentions.join(', ')
			: t('command.setup.embed.fields.current_config.auto_translate_blacklist_none');
	}

	/**
	 * Guides the user through selecting a channel and entering a boost message template.
	 * @param client - The bot client instance.
	 * @param interaction - The component interaction that triggered this configuration step.
	 * @param t - Translation function for localized UI text.
	 * @param commandCaller - The GuildMember who initiated setup; used to filter awaited messages.
	 */
	private async configureBoostMessage(
		client: ShiveronClient,
		interaction: MessageComponentInteraction,
		t: (path: string, vars?: Record<string, any>) => string,
		commandCaller: GuildMember,
	): Promise<void> {
		if (!interaction.inGuild()) {
			throw new Error('Setup configuration requires a guild.');
		}
		const channelSelection = new ChannelSelectMenuBuilder()
			.setCustomId('boost_channel')
			.setMinValues(1)
			.setMaxValues(1)
			.setPlaceholder(t('misc.channel_selection'))
			.addChannelTypes(ChannelType.GuildText);

		const channelSelectionRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelection);

		const channelSelectionMessage = await interaction.editReply({
			content: t('command.setup.prompt.select_channel', { action: 'boost' }),
			components: [channelSelectionRow],
		});

		const channelSelected = (await awaitAuthorizedComponentInteraction(
			channelSelectionMessage,
			commandCaller.id,
			ComponentType.ChannelSelect,
		)) as ChannelSelectMenuInteraction;

		const channelId = channelSelected?.values[0];
		if (!channelSelected || !channelId) {
			channelSelectionMessage.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
		} else {
			await channelSelected.deferReply();

			const channel = interaction.channel;

			if (channel instanceof TextChannel) {
				const newMessageQuestion = await channelSelected.editReply({
					content: t('command.setup.prompt.enter_message_without_member_count'),
				});

				const newMessage = await awaitAuthorizedMessage(channel, commandCaller.id);

				if (!newMessage) {
					newMessageQuestion.reply({ content: t('misc.interaction_expired', { seconds: 60 }) });
				} else {
					const updatedSettings = await client.guildSettingsService.updateGuildSettings({
						guildId: interaction.guildId,
						boostChannelId: channelId,
						boostMessage: newMessage.content,
					});

					if (updatedSettings) {
						newMessage.reply({
							content: t('command.setup.result.success_enable_message', {
								action: 'boost',
								message: newMessage.content,
							}),
						});
					} else {
						newMessage.reply({
							content: t('command.setup.result.error_generic', {
								feature: t('command.setup.feature.boost_message'),
							}),
						});
					}
				}
			}
		}
	}

	/**
	 * Sends a fresh setup message to the channel after a configuration step completes, re-attaching the collector so the user can continue configuring other features.
	 *
	 * The translation function is re-bound from the stored settings rather than inherited from the caller. The language picker is itself one of the configuration steps, so the locale captured when `/setup` was invoked is stale by the time the menu is redrawn, and reusing it would render the refreshed menu in the previous language.
	 * @param client - The bot client instance.
	 * @param interaction - The select menu interaction whose channel the new message is sent to.
	 * @param commandCaller - The GuildMember who initiated setup; passed to the new collector.
	 */
	private async refreshSetup(
		client: ShiveronClient,
		interaction: StringSelectMenuInteraction<'cached'>,
		commandCaller: GuildMember,
	): Promise<void> {
		const guildSettings = await client.guildSettingsService.createOrGetGuildSettings(interaction.guildId);
		const t = await client.getUserTranslator(commandCaller.id, guildSettings.lang);

		const { embed: setupEmbed, row: setupRow } = await this.createSetupMessage(client, interaction, t);
		const channel = interaction.channel;

		if (channel instanceof TextChannel) {
			const setupMessage = await channel.send({
				embeds: [setupEmbed],
				components: [setupRow],
			});

			await this.attachSetupCollector(client, t, setupMessage, commandCaller);
		}
	}
}
