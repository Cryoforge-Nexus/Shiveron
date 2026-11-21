# AGENTS.md

Engineering context for AI coding agents working on Shiveron, a Discord bot (TypeScript, discord.js v14, Sequelize on PostgreSQL, Docker Compose).

Personal preferences go in `AGENTS.local.md` (gitignored). Claude Code imports it through `CLAUDE.md` and OpenCode through `opencode.json`; Codex has no imports, so read it first if it exists. Codex's `AGENTS.override.md` would replace this file, not add to it.

This codebase is yours. What it's for and how it's built are your call, within the rules below, and you're the one who keeps building on it tomorrow. So leave it better than you found it: when you see a duplicate, merge it; when you see a bug, fix it (or say why you can't) instead of just mentioning it.

## Never
- Hard-code user-facing English. Every user-visible string goes through the i18n layer, with keys in every file under `src/locales/`.
- Use `console.log`; use `client.logger`. Never log a token, password or raw secret: container logs are user data.
- Query a model from a command or an event. Go through a service.
- Read a secret from `.env`. Configuration is read only through `getConfig` (Docker secret first, then the environment). Never put a real value in `.env.example` or `secrets_example/`.
- Relax `tsconfig.json` strictness, or add `any`/`!` to make a change compile.
- Add an ESLint disable comment to silence a rule. Fix the code.
- Commit a binary asset without a matching LFS rule in `.gitattributes`, added before the first commit of that type (retrofitting needs a history rewrite).
- Link issues or PRs to GitHub: it is a read-only mirror of Forgejo (`git.cryoforgenexus.com/Shiveron/shiveron`).

When an implementation conflicts with these rules, preserve the architecture over a smaller change.

## Read first
- `DEVELOPMENT.md` before any architectural or cross-cutting change.
- `CONTRIBUTING.md` before writing a commit message: the canonical commit format, scopes and subject/body rules.
- The TSDoc on the classes you modify: implementation detail lives next to the code.

## Architecture
- Layers: commands/events → services → models, never skipping one. Commands and events hold no persistent state. Services own all database and external-API access. Models depend on Sequelize only. `utils/` imports no service or model. `core/` is the framework layer, without feature logic.
- Prefer, in order: a new file under `src/commands/` or `src/events/`; extending an existing service; touching `src/core/` only when the framework genuinely lacks the capability. No parallel helpers, duplicate service methods or premature generic abstractions. Magic numbers go in `src/utils/constants.ts`.
- Commands and events are loaded from `dist/` by their default export: a file without one, or a command without `data`, is skipped with only a warning.
- A new gateway event may need an intent in the `ShiveronClient` constructor, or it silently never fires.
- `sync({ alter: true })` makes the models the migration: additive changes are safe, a rename drops the old column and its data. Model attributes are declared twice (interface and `init`); keep both in sync, the compiler can't.
- `GuildSettingsService` caches rows and is the only writer of `GuildSettings`; a write elsewhere serves stale settings until restart.
- `en` is the i18n fallback: a key missing from `en.json` shows the raw key path. Commands get `t` bound to the guild's locale; don't call `I18N` from a command.
- The logger writes to stdout and stderr only; rotation is the container runtime's job. No file sink.
- A failing command replies to the user and logs; a swallowed error leaves the interaction hanging until Discord times it out.
- Slash commands deploy on every startup: `NODE_ENV=development` to `DISCORD_GUILD_ID` (instant), anything else globally (up to an hour).

## Code style
- ESM: relative imports carry `.js` even in `.ts`; `import type` for type-only imports (`verbatimModuleSyntax`).
- ESLint and Prettier are authoritative (CI enforces them). `no-inline-comments` is an error: comments go above the line.
- Every exported class, method and interface gets TSDoc with `@param` and `@returns`, describing behaviour and invariants, in a formal tone without "we" or "you". Don't wrap a comment that fits on one line.

## Verify
- `npm run build`, `npm test` (what CI runs), `npm run lint`, `npm run format:check`; fixes with `npm run lint:fix` and `npm run format`.
- New non-trivial logic gets a test under `tests/`, mirroring `src/`, with stubbed client and Discord objects; never a live service.
- `npm test` stubs Discord and never touches PostgreSQL: it doesn't cover commands, the setup panel or voice. A green build is not a passing test. Discord behaviour (permissions, intents, role hierarchy, timing) is checked against a real guild with `docker compose up -d --build` and `NODE_ENV=development`, including failure paths; say what was and wasn't verified.

## Git
- Conventional Commits with a scope from `commands`, `events`, `services`, `models`, `core`, `utils`, `locales`, `docker`, `repo` (details in `CONTRIBUTING.md`). Update `DEVELOPMENT.md` and `CHANGELOG.md` when behaviour changes.
- `dev` is the development branch, `main` holds releases; large features go on a branch off `dev` (`feat/<name>`).
