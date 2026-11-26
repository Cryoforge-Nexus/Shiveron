import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const script = fileURLToPath(new URL('../../../.forgejo/scripts/auto-labeler.cjs', import.meta.url));

test('the labeler resolves paginated labels and applies only the selected scopes to the pull request', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'shiveron-labeler-'));
	const eventPath = join(directory, 'event.json');
	t.after(async () => {
		await unlink(eventPath);
		await rmdir(directory);
	});
	await writeFile(
		eventPath,
		JSON.stringify({
			pull_request: {
				number: 12,
				body: '### Summary\nscope/utils\n### Scope of Changes\nCORE, services, unknown\n### Checks\nscope/docker',
			},
		}),
	);

	const requests: { method: string | undefined; url: string | undefined; body: string }[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.setEncoding('utf8');
		request.on('data', (chunk: string) => {
			body += chunk;
		});
		request.on('end', () => {
			requests.push({ method: request.method, url: request.url, body });
			response.setHeader('Content-Type', 'application/json');
			if (request.method === 'GET' && request.url?.endsWith('page=1')) {
				const labels = Array.from({ length: 50 }, (_, id) => ({ id, name: `unrelated-${id}` }));
				labels[0] = { id: 1, name: 'scope/core' };
				response.end(JSON.stringify(labels));
			} else if (request.method === 'GET') {
				response.end(JSON.stringify([{ id: 55, name: 'scope/services' }]));
			} else {
				response.end('[]');
			}
		});
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	t.after(() => server.close());

	const address = server.address();
	assert.ok(address && typeof address === 'object');
	await runFile(process.execPath, [script], {
		env: {
			...process.env,
			FORGEJO_API_URL: `http://127.0.0.1:${address.port}/api/v1`,
			FORGEJO_EVENT_PATH: eventPath,
			FORGEJO_REPOSITORY: 'example/shiveron',
			FORGEJO_TOKEN: 'test-token',
		},
		timeout: 5000,
	});

	assert.deepEqual(requests, [
		{ method: 'GET', url: '/api/v1/repos/example/shiveron/labels?limit=50&page=1', body: '' },
		{ method: 'GET', url: '/api/v1/repos/example/shiveron/labels?limit=50&page=2', body: '' },
		{ method: 'POST', url: '/api/v1/repos/example/shiveron/issues/12/labels', body: '{"labels":[1,55]}' },
	]);
});
