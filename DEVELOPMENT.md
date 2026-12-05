# Development Guidelines

This file is the single source of truth for architecture, conventions, and workflow for contributors working on Shiveron.

## Documentation map

Documentation is layered by altitude. Keep content at the layer it belongs to, so no single file ends up hoarding everything.

- **[`README.md`](README.md)**: for people who want to *run* Shiveron. What it does, how to invite the hosted instance, how to self-host it. No engineering content.
- **[`CONTRIBUTING.md`](CONTRIBUTING.md)**: the *process*. Where development happens, branch strategy, commit conventions, what a pull request must contain.
- **This file (`DEVELOPMENT.md`)**: the *engineering manual*. Architecture, cross-cutting conventions, and the invariants that hold no matter which feature is being touched. There is a finite set of these, so this file should grow slowly.
- **TSDoc comments in the source (`/** ... */`)**: how an individual class or function actually works. Implementation detail lives next to the code, not here.

## Project layout

Shiveron is a single TypeScript package targeting Node.js, built with `tsc` and deployed as a Docker Compose stack. Everything under `src/` compiles to `dist/`, which is what actually runs.

- `src/bot.ts`: entry point. Constructs a `ShiveronClient` and starts it. Deliberately trivial.
- `src/core/`: the framework layer. `ShiveronClient` (the discord.js client, plus command/event loading and slash-command deployment), `BaseCommand` and `BaseEvent` (the contracts every feature implements), `Database` (PostgreSQL connection and migrations), `I18N` (locale loading and key resolution), `ShiveronLogger` (console and file logging).
- `src/commands/`: one file per slash command, grouped into subfolders by category (`leveling/`, `moderation/`, `setup/`, `utility/`). The subfolder name is organizational only; the loader walks every subfolder.
- `src/events/`: one file per Discord gateway event handler. A handler that outgrows a single file gets a subfolder named after its feature, holding the modules it delegates to — `voice/` for the temporary voice channels. The event loader reads `dist/events/` without recursing, so these subfolders are never mistaken for handlers.
- `src/services/`: all database and external-API access. Commands and events call services; they never touch models or `fetch` directly.
- `src/models/`: Typed PostgreSQL rows, one per table.
- `src/utils/`: pure helpers with no Discord or database state. `discord/` holds helpers that do take discord.js types but hold no state of their own. A helper with exactly one caller does not belong here; keep it next to the code that uses it until a second caller appears.
- `src/locales/`: one JSON file per supported language, copied into `dist/locales/` by the build.
- `assets/`: binary project assets (icon, artwork). Tracked with Git LFS.
- `docker/`: the `Dockerfile`.
- `secrets_example/`: templates for the Docker secret files. Copy to `secrets/`, which is gitignored.

## Layering rules

The dependency direction is one-way, and keeping it that way is what makes commands cheap to add and delete:

```
commands / events  →  services  →  models  →  database
        ↓                ↓
      utils            utils
```

- **Commands and events** own Discord interaction handling: parsing options, permission checks, building embeds, replying. They hold no persistent state.
- **Services** own everything that talks to the outside world: the database and the LibreTranslate API. A service takes a logger in its constructor and returns plain data or model instances.
- **Models** describe the persisted rows. **Services** use parameterized PostgreSQL queries.
- **Utils** must stay dependency-light. Do not import a service or a model from `src/utils/`.

Never reach past a layer. A command that queries a model directly is the change most likely to be sent back in review.

## Adding a command

Create a TypeScript file in the matching subfolder of `src/commands/`, exporting a class that extends `BaseCommand` as its **default export**. The loader imports every `.js` file under `dist/commands/*/`, instantiates the default export, and skips anything without a `data` property, logging a warning.

A command supplies two things:

- `data`: a `SlashCommandBuilder` describing the command as Discord sees it.
- `execute(client, interaction, t)`: the handler. `t` is the translation function, bound to the invoker's preferred locale with server and English fallback.

Implement the optional `autocomplete(client, interaction)` method only if the command declares autocomplete options.

Commands are deployed to Discord on every startup. In `development` mode they register against `DISCORD_GUILD_ID` only, which propagates instantly; otherwise they register globally, which Discord can take up to an hour to roll out. Use the guild path while iterating.

## Adding an event

Create a TypeScript file in `src/events/`, exporting a class that extends `BaseEvent<K>` as its default export, where `K` is a key of discord.js' `ClientEvents`. It must declare:

- `name`: the gateway event name, which must match `K`.
- `once`: whether the handler fires once or on every occurrence.
- `execute(client, ...args)`: the handler, with `args` typed by discord.js for that event.

If a new event requires a gateway intent that is not already requested, add it to the intents array in the `ShiveronClient` constructor. A missing intent fails silently: the event simply never fires, which is a slow bug to find.

## Internationalization

Every user-visible string goes through the i18n layer. There are no exceptions, including error messages and ephemeral replies.

- Add the key to `src/locales/en.json` **and to every other locale file**. Missing keys fall back to the server locale for personal replies and then to English, so a key missing elsewhere degrades to English, but a key missing from `en.json` degrades to the raw key path being shown to the user.
- Keys are dot-separated paths into the nested JSON (`command.ban.success_temporary`), resolved by `I18N.translate`.
- Interpolation uses `${name}` placeholders, filled from the `vars` object.
- Keep the key hierarchy mirroring the code structure (`command.<name>.<case>`), so an unused key is easy to spot when a command is deleted.

## Configuration and secrets

Configuration is read through `getConfig(name)` in `src/utils/config.ts`, which checks `/run/secrets/<lowercase-name>` first and falls back to `process.env[name]`. This is what lets the same code path serve a Docker secret in production and a plain environment variable in local development.

- **Secrets** (the Discord token, the database password) are mounted as Docker secrets and must never be read from `.env`. Templates live in `secrets_example/`.
- **Non-secret configuration** (client ID, guild ID, database name, `NODE_ENV`, LibreTranslate URL) lives in `.env`, templated by `.env.example`.
- Neither `.env` nor `secrets/` is ever committed. Both are gitignored, and adding a real value to `.env.example` is a leak.

## Database

The bot uses node-postgres. Startup retries the database connection every five seconds, then applies pending migrations transactionally. An advisory lock serializes concurrent startups. A migration failure aborts startup so deployment logs show the actual error.

- `sync({ alter: true })` means **the models are the migration**. Adding a column to a model applies it on the next boot. This is convenient and it is also a footgun: renaming a field drops the old column and its data. Treat any destructive schema change as needing a deliberate migration plan, not a model edit.
- Append schema changes to `src/core/migrations.ts` and update the matching row interfaces. The first migration adopts existing tables in place and adds missing guild settings fields. It retains legacy columns, timestamps, and the infraction sequence.
- Query only from services.

`GuildSettingsService` caches rows in memory, because guild settings are read on nearly every message and every voice state change. The cache is correct only because the service is the sole writer of `GuildSettings`: it invalidates on update and on delete. Writing that table from anywhere else silently serves stale settings until the process restarts. The cache is also per-process, so running more than one bot instance against one database would need it replaced with a shared store.

## Logging and error handling

- Use `client.logger` (`ShiveronLogger`), never `console.log`. It writes timestamped lines to stdout and stderr, and nothing else. Collection, rotation and retention belong to the container runtime; `docker-compose.yml` caps each service at five 10 MB files. Read them with `docker compose logs -f`.
- Levels: `info` for lifecycle events, `warn` for a recoverable problem or a skipped item, `error` for a failed operation, `debug` for per-item detail that would be noise in normal operation.
- Catch at the boundary where you can still do something useful. A command that fails should reply to the user *and* log; swallowing the error leaves the interaction hanging until Discord times it out.
- Never log a token, a password, or a raw secret value. Container logs are user data and are treated as such in [SECURITY.md](SECURITY.md).

`/setup` shows the current destination for each activity log category. The **Activity Logs** menu can assign a shared destination or disable several categories in a single settings update. Every route starts disabled. `ActivityLogService` reads the current route from `GuildSettingsService`, uses the guild locale, and rechecks channel permissions before sending. The bot needs View Channel, Send Messages and Embed Links. Message routes also require a destination hidden from `@everyone`. Administrators control any role or member overrides on that channel.

Message logs use the snapshots Discord provides. Uncached deletions can include an ID without text or an author, and bulk deletions are summarized in one entry. Shiveron's own messages and messages in configured log channels are excluded. Activity embeds are sent to Discord and message excerpts are kept out of PostgreSQL and container logs. Gateway events describe observed changes. Shiveron's moderation action entries identify the moderator who requested the action.

Activity embed titles and severity colors are assigned per event. The embed author uses the available member's display name and avatar. The footer uses the server name and Discord's timestamp display. Fence user-written excerpts with `activityLogCodeBlock` so Markdown and pasted code fences stay inside the quoted text.

The **Moderation** route includes slash-command invocations and confirmed actions. Discord's audit events provide external kicks and the actor for timeout changes. Member role grants and removals are logged under **Members**. Timeout and role changes fall back to member snapshots when the bot lacks View Audit Log. Discord reports the timeout deadline, and clearing it explicitly produces a removal record. The **Voice** route includes channel transitions, self and server mute and deafen changes, audited moderator moves, and the temporary channel lifecycle.

The **Server and channels** route includes threads and invitations. Invite create and delete events require Manage Channels in the corresponding channel. Invite updates use audit events and require View Audit Log. Invite logs show a stable reference derived from the code to avoid exposing the link. Thread events are limited to threads Discord makes visible to the bot.

## Leveling

`LevelingService` owns member XP, reward roles and level-up announcements. Each level-up is also published to the `leveling` activity log category through `ActivityLogService`, independently of the announcement mode. It is off in every server until an administrator enables it in `/setup`.

- Only chat and voice XP are stored, in `memberLevel`. The level, the progress bar and the chat hours estimate are derived on read from the curve in `src/utils/leveling.ts`, so changing the curve or the rates in `constants.ts` needs no data migration. Rank is one more than the number of members with more total XP.
- Chat XP is granted from `MessageCreateEvent` before any translation work, behind a per-member cooldown held in memory. A restart forgets the cooldowns, which lets one extra message through.
- A chat message is paid only when it passes `assessMessage` and `isRepeat` in `src/utils/chatQuality.ts`, and only a paid message claims the cooldown. Too short, gibberish (long character runs, few distinct characters, repeated words, a mash with almost no vowels) and near-copies (Dice similarity of at least 0.85 against the member's last five messages in ten minutes) earn nothing. The gain is the random base times a length factor (0.4 at eight letters, 1 at one hundred) times a conversation factor (plus 0.25 per other member who wrote in the same channel in the last five minutes, at most plus 0.5). Messages from members still on cooldown count as conversation, messages that fail the substance checks do not.
- A message of twenty letters or more whose language the local `eld` detector cannot settle is sent to LibreTranslate `/detect`. A confidence below 20 blocks the XP. Each member is checked at most once every ten seconds, and a throttled, slow (two seconds) or failed check lets the message through, so LibreTranslate being down never costs XP. The confidence floor is an untuned default. Repeat history, channel activity and verification timestamps are in memory and pruned on the voice tick.
- Voice XP comes from a tick every minute over the voice states discord.js already caches, so nothing needs rebuilding after a restart. A channel pays only while it holds two non-bot members, the AFK channel never pays, deafened members earn nothing and muted members earn half. The elapsed time is stored separately from XP and includes muted time. The tick and the cooldowns are per process: two bot instances against one database would each credit voice XP.
- Every write is an atomic increment through one `INSERT ... ON CONFLICT DO UPDATE`, so concurrent grants cannot lose updates, and the totals before and after the write detect level-ups.
- A server holds at most one reward role per level. Reward changes are not applied retroactively: a member's roles are brought in line with the current configuration at their next level-up, including rewards for levels already passed, and again when they rejoin. In replace mode only the highest earned reward is kept and other reward roles are removed. The bot needs Manage Roles, and a reward role must be below its highest role and not managed by an integration. A role that cannot be granted is skipped and logged, and the member's next level-up retries it.
- Announcements go to the channel where the member was active (the voice channel's own chat for voice), to one configured channel, or nowhere. They mention without pinging.
- A member who leaves keeps their XP. A ban deletes it, removing the bot from a server deletes the server's XP and rewards, and deleting a role removes the rewards that granted it.

## TypeScript conventions

`tsconfig.json` runs in strict mode with the additional checks turned on, including `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noUnusedLocals`, and `noPropertyAccessFromIndexSignature`. These are deliberate. Do not relax them to make a specific change compile.

- The project is **ESM**. Relative imports must carry the `.js` extension, even in `.ts` source, because that is what the emitted output resolves.
- Prefer `import type` for type-only imports; `verbatimModuleSyntax` is on.
- Avoid `any`. It appears in the existing i18n and event-loading code where genuinely unavoidable; it is not a precedent to extend.
- Narrow nullable values with an explicit check. For guild-only commands, use `inCachedGuild()` before accessing the guild or its members. `getConfig()` already returns a string and uses an empty string for an unset value.
- Magic numbers belong in `src/utils/constants.ts`, named and grouped, not inlined into a handler.

## Documentation style

- **Objective tone.** Doc comments and inline comments are written in a neutral, formal register.
- **No personal pronouns.** Avoid "we", "our", "you", "your". Prefer "The buffer is initialized" over "We initialize the buffer".
- **Every exported class, method, and interface gets a TSDoc comment** describing what it does, with `@param` for each parameter and `@returns` where a value is returned. This is the existing standard across `src/`; match it.
- **Focus on behaviour and invariants**, not on restating the signature.
- **Do not wrap comments artificially.** If a comment fits on one line, leave it on one line. Break across lines only when the content is genuinely long.
- Inline comments (`//`) go **above** the line they explain. ESLint enforces this: `no-inline-comments` is an error.

## Code style

ESLint and Prettier are authoritative, and CI enforces both. The rules worth knowing before you write rather than after the linter tells you:

- **Tabs** for indentation, width 4. **Single quotes.** Semicolons required. Trailing commas everywhere. 120-column print width.
- Stroustrup brace style, `const` over `let`, no `var`.
- Maximum 4 nested callbacks and 2 statements per line.
- LF line endings, enforced by both Prettier and `.gitattributes`.

## Assets and Git LFS

Binary assets live in `assets/` and are tracked with [Git LFS](https://git-lfs.com). Run `git lfs install` once before cloning, then `git lfs pull` in an existing clone; without it, those files check out as pointer text.

The tracked extensions are declared in [`.gitattributes`](.gitattributes) and cover images, fonts, audio, and video. SVG is deliberately excluded: it is XML, and keeping it in regular Git preserves readable diffs. Add new binary formats to `.gitattributes` **before** committing the first file of that type, since retroactively converting a committed file requires a history rewrite.

## Development setup

### Prerequisites

- [Node.js](https://nodejs.org) 26 (matches CI and the container runtime)
- [Docker](https://www.docker.com) with Compose, for the full stack
- [Git LFS](https://git-lfs.com), for the assets

The TypeScript compiler stays on 6.x while the ESLint parser peer range excludes TypeScript 7.

Forgejo runs its jobs in Node 26 containers. Checkout uses Git and the repository token for the fetch step, discards the credentials afterwards, and checks out the commit from the event. The labeler selects the pull request base commit. Commit lint fetches both sides with full history. Jobs that need LFS content pull it explicitly.

The database image stays on PostgreSQL 16. Its build updates libxml2 and uses Alpine su-exec to drop privileges. A PostgreSQL major upgrade requires migrating or restoring the existing database volume.

LibreTranslate 1.10.0 builds from checksum-verified source on Ubuntu 24.04 for CPU and NVIDIA CUDA 12.9 with Ubuntu 24.04 for GPU. The build updates Flask, Werkzeug, Waitress and related packages. The CUDA build uses ONNX Runtime 1.26, the last PyPI minor that targets CUDA 12 by default, and builds MiniSBD against the GPU wheel. It keeps PyMuPDF on 1.27.2.3 because PyMuPDF 2 also installs the CPU ONNX package, which provides the same Python module. Both variants use the same unprivileged account and model volume. Compose limits access to the application network and disables the web UI. Refresh distribution packages with `docker compose build --pull --no-cache shiveron_db shiveron_libretranslate`. Include the CUDA Compose override when refreshing the GPU image.

### Building

```bash
git clone https://git.cryoforgenexus.com/Shiveron/shiveron.git
cd shiveron
git lfs pull
npm install
npm run build
```

`npm run build` wipes `dist/`, runs `tsc`, and copies `src/locales/` into `dist/locales/`. The locale copy is a build step, not a compile output, so a locale change requires a rebuild to take effect.

### Running

The bot needs a database and a translation backend, so the practical way to run it is the full Compose stack:

```bash
docker compose up -d --build
docker compose logs -f
docker compose stop
```

The first startup downloads the LibreTranslate language models and takes several minutes. The bot waits on LibreTranslate's healthcheck through `depends_on`, so its container produces no output at all until the models are in place. `docker compose ps` is the way to watch that first boot.

Set `NODE_ENV=development` and `DISCORD_GUILD_ID` in `.env` while iterating, so slash commands register against a single test guild instead of globally.

#### GPU inference

Translation is the slowest operation the bot performs, and it is CPU-bound by default. `docker-compose.gpu.yml` is an optional override that swaps LibreTranslate for its CUDA image and reserves an NVIDIA device:

```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

It requires the NVIDIA Container Toolkit and a driver compatible with CUDA 12.9 on the host. Without the Toolkit, the container fails to start rather than falling back to CPU. The language model volume is shared with the CPU stack, so switching between the two does not re-download anything.

`LT_THREADS` is easy to misread. It sets the WSGI server's thread count, so it governs how many requests are served at once and has no effect on how fast any one translation runs. Inference threading is Argos's own concern and is left at its defaults.

Single-request latency is bounded by the host CPU, and measurements on a twelve-core machine put the ceiling near three translations per second however the threading is arranged. Under concurrent load the per-request 95th percentile reaches several seconds, which is what `TRANSLATION_REQUEST_TIMEOUT_MS` is sized against. Moving inference to a GPU is the only change that lifts that ceiling.

`LT_LOAD_ONLY` restricts which language models load, which cuts both startup time and resident memory; `en` must stay in the list because Argos pivots every other pair through English, translating French to Spanish as two inference passes rather than one.

### Linting

CI runs both checks on every pull request and blocks the merge if either fails. Run them locally first:

```bash
npm run lint
npm run format:check
```

To apply the fixes:

```bash
npm run lint:fix
npm run format
```

### Testing

On a disposable PostgreSQL database, set `SHIVERON_TEST_PG=1` and provide the usual `DB_*` environment variables to run the migration and service integration test.

`npm test` compiles `src/` and `tests/` into `dist-test/` (the shipped `dist/` is untouched) and runs the result on Node's built-in test runner. CI runs it on every pull request and every push to `dev`.

- **Layout:** `tests/` mirrors `src/`, one `<Name>.test.ts` per module. Shared stubs live in `tests/helpers.ts`.
- **What is stubbed:** the Discord client, messages, reactions and users are plain objects cast to the type the handler expects, and `fetch` is replaced for `LibreTranslateService`. Nothing opens a socket.
- **What is not covered:** slash commands, the setup panel, voice channels, and every service that reads or writes PostgreSQL. Those have no stub-friendly seam yet.
- **Locales:** `tests/core/locales.test.ts` fails when a locale lacks a key `en.json` has, has an extra one, or uses different `${placeholders}`.

Passing tests do not mean a Discord feature works. "Tested" for such a change also means it was exercised against a real guild, including its failure paths (missing permissions, deleted channel, target user outranking the bot). Say so explicitly in the pull request description.
