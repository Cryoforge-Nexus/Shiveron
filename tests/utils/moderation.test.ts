import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatInputCommandInteraction, GuildMember } from 'discord.js';
import { validateAuthor } from '../../src/utils/discord/moderation.js';
import { echoTranslator } from '../helpers.js';

test('moderation rejects missing members, self-targeting, admins and peers or higher roles', async () => {
	const expected = [
		[null, 1, 'member_not_found'],
		[{ id: 'author' }, 1, 'self'],
		[{ id: 'target', admin: true }, 1, 'administrator'],
		[{ id: 'target' }, 0, 'hierarchy'],
		[{ id: 'target' }, -1, 'hierarchy'],
		[{ id: 'target' }, 1, null],
	] as const;

	for (const [member, position, error] of expected) {
		const replies: string[] = [];
		const interaction = {
			editReply: async ({ content }: { content: string }) => replies.push(content),
		} as unknown as ChatInputCommandInteraction;
		const author = {
			id: 'author',
			roles: { highest: { comparePositionTo: () => position } },
		} as unknown as GuildMember;
		const target = member
			? ({
					id: member.id,
					permissions: { has: () => 'admin' in member && member.admin },
					roles: { highest: {} },
				} as unknown as GuildMember)
			: null;

		assert.equal(await validateAuthor(interaction, target, author, echoTranslator), error === null);
		assert.deepEqual(replies, error === null ? [] : [`error.moderation.${error}`]);
	}
});
