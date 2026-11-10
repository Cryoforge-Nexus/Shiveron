import type { ShiveronLogger } from '../src/core/ShiveronLogger.js';

const noop = (): void => undefined;

/** A logger that discards everything, so tests do not print the service's own log lines. */
export const silentLogger = { info: noop, warn: noop, error: noop, debug: noop } as unknown as ShiveronLogger;

/** A translator that returns the key and its variables, so a test can assert on which message was chosen. */
export const echoTranslator = (path: string, vars: Record<string, unknown> = {}): string =>
	`${path}${Object.keys(vars).length ? ` ${JSON.stringify(vars)}` : ''}`;
