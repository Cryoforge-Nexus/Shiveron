const { readFile } = require('node:fs/promises');

const scopes = ['commands', 'events', 'services', 'models', 'core', 'utils', 'locales', 'docker', 'repo'];

/** Applies repository scope labels to the issue or pull request in the Forgejo event payload. */
async function applyScopeLabels() {
	const { FORGEJO_API_URL, FORGEJO_EVENT_PATH, FORGEJO_REPOSITORY, FORGEJO_TOKEN } = process.env;
	const payload = JSON.parse(await readFile(FORGEJO_EVENT_PATH, 'utf8'));
	const entry = payload.issue ?? payload.pull_request;
	const scopeMatch = entry?.body?.match(/### Scope of Changes\s+([\s\S]*?)(?=###|$)/);
	if (!scopeMatch) return;

	const selected = scopeMatch[1].split(',').map((scope) => scope.trim().toLowerCase());
	const wanted = new Set(scopes.filter((scope) => selected.includes(scope)).map((scope) => `scope/${scope}`));
	if (wanted.size === 0) return;

	const repoUrl = `${FORGEJO_API_URL}/repos/${FORGEJO_REPOSITORY}`;
	const headers = { Authorization: `token ${FORGEJO_TOKEN}`, 'Content-Type': 'application/json' };
	const ids = [];
	const pageSize = 50;

	for (let page = 1; wanted.size > 0; page++) {
		const response = await fetch(`${repoUrl}/labels?limit=${pageSize}&page=${page}`, {
			headers,
			redirect: 'error',
			signal: AbortSignal.timeout(15000),
		});
		if (!response.ok) throw new Error(`Forgejo could not list repository labels (HTTP ${response.status})`);

		const labels = await response.json();
		for (const label of labels) {
			if (wanted.delete(label.name)) ids.push(label.id);
		}
		if (labels.length === 0) break;
	}
	if (ids.length === 0) return;

	const response = await fetch(`${repoUrl}/issues/${entry.number}/labels`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ labels: ids }),
		redirect: 'error',
		signal: AbortSignal.timeout(15000),
	});
	if (!response.ok) throw new Error(`Forgejo could not apply scope labels (HTTP ${response.status})`);
}

applyScopeLabels().catch((error) => {
	process.stderr.write(`${error.message}\n`);
	process.exitCode = 1;
});
