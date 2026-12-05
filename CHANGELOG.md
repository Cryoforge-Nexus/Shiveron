# Changelog

All notable changes to Shiveron are documented here. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added

- Leveling. Members earn XP for chatting and for time in voice channels with other people, and level up on a shared curve. `/rank` shows a member's level, progress, chat and voice XP, time equivalents and server rank, and `/leaderboard` ranks the top members by chat or voice XP. Administrators enable it and choose where level-ups are announced in `/setup`, and can grant roles at chosen levels, either stacking them or replacing the previous reward. XP is kept when a member leaves, a ban removes it, and reward roles return when a member rejoins.
- Chat XP now depends on the message. Repeated, very short and gibberish messages earn nothing, longer messages earn more, and talking with other members in the same channel earns a bonus of up to half again. Long messages whose language the bot cannot recognise are also checked by LibreTranslate, and the check is skipped whenever it is unavailable.
- Activity logs now cover thread creation, updates and deletion, invite changes, moderation command use, external kicks, timeout changes, and self and server mute and deafen changes.
- Administrators can see activity log destinations in `/setup` and assign one channel to multiple categories at once. Categories cover message edits and deletions, voice activity, member changes, role changes, moderation, server or channel changes, and level-ups. A level-up record names the member, the level and any reward roles granted, whether or not the announcement is on.
- Server staff can exclude members and roles from automatic translation alongside channels.
- Members can use `/language` to choose their language for bot commands and their temporary voice controls. Automatic translations in temporary voice chat also use the owner's language when supported. Shiveron privately prompts new members who have no preference.
- Automated tests (`npm test`) for the text utilities, locale parity, `I18N`, `LibreTranslateService` and the message and reaction handlers, run by CI on every pull request and push to `dev`
- CI checks that every commit in a pull request follows the Conventional Commits format, and cancels a superseded pull request run
- Issue forms (bug report, feature request, enhancement, documentation, testing, breaking change) and a pull request form, each with a "Scope of Changes" field. A workflow turns the ticked scopes into `scope/<name>` labels. Blank issues are disabled, and the issue chooser links to `SECURITY.md`
- LibreTranslate reachability is checked at startup and reported in the logs, instead of only failing at the first translation
- LibreTranslate timings are logged at `debug` level, so slow translations can be attributed to the backend rather than guessed at
- `LT_THREADS` and `LT_LOAD_ONLY` in `.env.example`, to tune how many requests LibreTranslate serves at once and which language models it loads. `linux_setup_and_run.sh` prompts for both
- `docker-compose.gpu.yml`, an optional override that runs LibreTranslate on an NVIDIA GPU. Translation on the CPU tops out at roughly three translations per second, and the GPU stack is the only thing that lifts that ceiling. Requires the NVIDIA Container Toolkit on the host
- Release workflow: pushing a `v*` tag publishes a Forgejo release whose notes are the matching CHANGELOG section, so the published notes are the ones written by hand

### Changed
- Activity log embeds show available member names and avatars, action emojis, severity colors, and the server name next to the timestamp. User-written text appears in code blocks.
- Replaced Sequelize with node-postgres and versioned migrations that preserve existing settings, moderation records, and temporary voice data
- Patched the PostgreSQL 16 image and rebuilt LibreTranslate 1.10.0 on Ubuntu 24.04 and NVIDIA CUDA 12.9 bases with updated web dependencies
- Updated Node.js to 26 LTS, refreshed the npm dependency tree, and removed the npm CLI from the bot runtime image
- Forgejo runs its jobs in Node containers, checks out code with Git, and applies scope labels through its REST API
- Guild settings are cached in memory after the first read, removing a database round trip from every message and voice state change
- Translation and language detection results are cached, so repeated phrases no longer re-run neural inference
- Auto-translation passes the already-detected source language to LibreTranslate instead of making it detect the language a second time
- Auto-translation ignores messages shorter than 12 characters, up from 4; detection on a handful of characters was guesswork the confidence gate rejected anyway
- LibreTranslate has a healthcheck and the bot waits on it through `depends_on`, replacing the polling loop in the container entrypoint
- Logging goes to stdout and stderr only. The `logs/` directory, its bind mount and the container entrypoint script are gone, and `docker-compose.yml` caps each service at five 10 MB files. An existing `logs/` directory can be deleted after upgrading
- Bot presence now points at Cryoforge Nexus
- `VoiceStateUpdateEvent` split into `src/events/voice/`: the handler now only routes, with channel lifecycle, the owner's control panel, the control message, permission building, and collector tracking each in their own module
- `VoiceCollectorManager` renamed to `CollectorManager` and moved alongside the rest of the voice code; the client property is now `client.collectorManager`
- Development moved to Cryoforge Nexus' Forgejo instance at `git.cryoforgenexus.com/Shiveron/shiveron`. GitHub is now a read-only mirror; issues and pull requests go to Forgejo
- Binary assets moved to `assets/` and are tracked with Git LFS
- Documentation split by altitude: `README.md` for running the bot, `CONTRIBUTING.md` for the process, `DEVELOPMENT.md` for the engineering manual
- Corrected the declared license in `package.json`, which said ISC while `LICENSE` has always been MIT
- Issue and pull request numbers in commits predating the migration refer to the archived GitHub tracker. History was not rewritten; `CONTRIBUTING.md` explains how to resolve them

### Fixed

- Moderation commands enforce role hierarchy before acting and report action failures.
- A localized string could be corrupted when a substituted value (a username, for instance) contained another `${placeholder}`; substitution is now a single pass
- Duration arguments such as `1.5h` or `1e3h` were silently read as `1h`; they are now rejected as invalid
- A command failure on an expired interaction surfaced as an unhandled rejection instead of being logged
- Auto-translation reply not being awaited, so a failed reply surfaced as an unhandled rejection instead of being logged
- Setup panel throwing instead of stopping cleanly when the join, leave or ban message prompt timed out
- LibreTranslate requests had no timeout, so an unresponsive backend held a message handler open for minutes rather than failing and logging

## [v1.2.0] — Message translation

### Added
- Auto-translation: messages are translated into the guild's configured language when a different language is detected, if the feature is enabled from the setup panel
- Flag emoji reaction translation: reacting to a message with a flag emoji translates it into that language
- `/translate` command, to translate a given text into a chosen language on demand
- Channel blacklist for auto-translation, configurable from the setup panel
- Autocompletion support in commands
- LibreTranslate added to the Docker stack as the self-hosted translation backend

### Fixed
- German translation missing from the setup panel
- Language names not going through the i18n layer in the setup panel
- Docker Compose stack failing to start in some cases

## [v1.1.2] — German translation

### Added
- German locale

## [v1.1.1] — Bug fixes

### Fixed
- Voice channel controls not refreshing in some cases
- Blacklisted users not being removed from the blacklist when already present and selected

### Changed
- Project unarchived; development resumed following the platform's revision of its privacy policy

## [v1.1.0] — Internationalization

### Added
- Internationalization, with a per-guild language setting. English and French at this stage

### Changed
- Refactored several parts of the codebase for performance

### Removed
- Deprecated packages

## [v1.0.0] — Initial release

### Added
- Moderation commands: ban, kick, timeout, warn, purge, and infraction history
- Temporary voice channels, with a contextual menu for users to manage their own channel (name, privacy, whitelist and blacklist, ownership transfer)
- Channel inheritance when the owner leaves, and auto-deletion of idle temporary channels
- Guild settings setup command
- Infraction storage, with an expiry check every 10 minutes
- Join and leave messages for voice channels
- Log files written to disk
- Docker-based deployment with PostgreSQL
- Linux setup script
