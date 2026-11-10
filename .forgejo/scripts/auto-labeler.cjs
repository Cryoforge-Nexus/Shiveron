// Applies a `scope/<name>` label for every scope ticked in the "Scope of Changes" field of an issue or pull request form. The file is CommonJS because actions/github-script loads it with `require` and the package itself is ESM.
module.exports = async ({ github, context }) => {
	const payload = context.payload;
	const body = payload.issue?.body || payload.pull_request?.body;
	if (!body) return;

	// Only the text under the "Scope of Changes" heading is read, so a scope mentioned elsewhere in the body cannot add a label.
	const scopeMatch = body.match(/### Scope of Changes\s+([\s\S]*?)(?=###|$)/);
	if (!scopeMatch) return;

	// Dropdown answers are rendered as a comma-separated list, so matching whole entries avoids a scope name matching inside another word.
	const selected = scopeMatch[1].split(',').map((entry) => entry.trim().toLowerCase());
	const availableScopes = ['commands', 'events', 'services', 'models', 'core', 'utils', 'locales', 'docker', 'repo'];
	const labelsToAdd = availableScopes.filter((scope) => selected.includes(scope)).map((scope) => `scope/${scope}`);
	if (labelsToAdd.length === 0) return;

	// Forgejo expects label IDs rather than names, so the repository labels are fetched to build the mapping.
	const { data: repoLabels } = await github.rest.issues.listLabelsForRepo({
		owner: context.repo.owner,
		repo: context.repo.repo,
	});
	const labelIdsToAdd = repoLabels.filter((label) => labelsToAdd.includes(label.name)).map((label) => label.id);
	if (labelIdsToAdd.length === 0) return;

	await github.rest.issues.addLabels({
		owner: context.repo.owner,
		repo: context.repo.repo,
		issue_number: context.issue.number || payload.pull_request?.number,
		labels: labelIdsToAdd,
	});
};
