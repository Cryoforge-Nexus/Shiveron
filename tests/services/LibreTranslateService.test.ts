import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { LibreTranslateService } from '../../src/services/LibreTranslateService.js';
import { silentLogger } from '../helpers.js';

const LANGUAGES = ['en', 'fr', 'de', 'nb', 'zh-Hans'].map((code) => ({ code, name: code }));
const FRENCH = "Bonjour tout le monde, comment allez-vous aujourd'hui ?";
const ENGLISH = 'Hello everyone, how are you doing today? I hope you are well.';

interface TranslateBody {
	q: string;
	source: string;
	target: string;
}

const realFetch = globalThis.fetch;
let translateCalls: TranslateBody[] = [];
let respond: (body: TranslateBody) => string = (body) => body.q;

beforeEach(() => {
	translateCalls = [];
	respond = (body) => body.q;
	process.env['LIBRETRANSLATE_URL'] = 'http://lt.test';

	globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = String(input);
		if (url.endsWith('/languages')) {
			return Response.json(LANGUAGES);
		}
		const body = JSON.parse(String(init?.body)) as TranslateBody;
		translateCalls.push(body);
		return Response.json({ translatedText: respond(body), detectedLanguage: { language: 'fr', confidence: 90 } });
	}) as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

test('mentions and links are masked on the wire and restored in the result', async () => {
	const service = new LibreTranslateService(silentLogger);
	respond = (body) => body.q.replace('Bonjour', 'Hello');

	const result = await service.translate(`Bonjour <@123> voir https://example.com tout le monde`, 'en', 'fr');

	assert.equal(translateCalls[0]?.q, 'Bonjour [0] voir [1] tout le monde');
	assert.equal(result.translatedText, 'Hello <@123> voir https://example.com tout le monde');
	assert.equal(result.sourceLanguage, 'fr');
});

test('a lost placeholder makes the service retry with the raw text', async () => {
	const service = new LibreTranslateService(silentLogger);
	respond = (body) => (body.q.includes('[0]') ? 'placeholder gone' : 'raw translation');

	const result = await service.translate('Bonjour <@123> tout le monde', 'en', 'fr');

	assert.equal(translateCalls.length, 2);
	assert.equal(translateCalls[1]?.q, 'Bonjour <@123> tout le monde');
	assert.equal(result.translatedText, 'raw translation');
});

test('the same request is served from the cache', async () => {
	const service = new LibreTranslateService(silentLogger);

	await service.translate(FRENCH, 'en', 'fr');
	await service.translate(FRENCH, 'en', 'fr');

	assert.equal(translateCalls.length, 1);
});

test('a text already in the target language is returned without a request', async () => {
	const service = new LibreTranslateService(silentLogger);

	const result = await service.translate(FRENCH, 'fr', 'fr');

	assert.equal(translateCalls.length, 0);
	assert.deepEqual(result, { translatedText: FRENCH, sourceLanguage: 'fr' });
});

test('a text with nothing but protected spans is returned without a request', async () => {
	const service = new LibreTranslateService(silentLogger);

	const result = await service.translate('<@1> 🎉 https://example.com', 'en', 'fr');

	assert.equal(translateCalls.length, 0);
	assert.equal(result.translatedText, '<@1> 🎉 https://example.com');
});

test('detector spellings are mapped to the instance spellings', async () => {
	const service = new LibreTranslateService(silentLogger);

	await service.translate(ENGLISH, 'no', 'en');
	await service.translate(ENGLISH, 'en', 'zh');

	assert.equal(translateCalls[0]?.target, 'nb');
	assert.equal(translateCalls[1]?.source, 'zh-Hans');
});

test('an unsupported target language is refused before any request', async () => {
	const service = new LibreTranslateService(silentLogger);

	await assert.rejects(service.translate(FRENCH, 'xx', 'fr'), /does not support target language xx/);
	assert.equal(translateCalls.length, 0);
});

test('resolveLanguage returns the instance code, or null when unsupported', async () => {
	const service = new LibreTranslateService(silentLogger);

	assert.equal(await service.resolveLanguage('no'), 'nb');
	assert.equal(await service.resolveLanguage('fr'), 'fr');
	assert.equal(await service.resolveLanguage('xx'), null);
});

test('without a source the language is detected locally and sent explicitly', async () => {
	const service = new LibreTranslateService(silentLogger);

	await service.translate(FRENCH, 'en');

	assert.equal(translateCalls[0]?.source, 'fr');
});

test('a failing instance surfaces as an error', async () => {
	const service = new LibreTranslateService(silentLogger);
	globalThis.fetch = (async () => new Response('boom', { status: 500 })) as typeof fetch;

	await assert.rejects(service.translate(FRENCH, 'en', 'fr'));
});

test('isAvailable reflects whether the instance answers', async () => {
	const service = new LibreTranslateService(silentLogger);
	assert.equal(await service.isAvailable(), true);

	globalThis.fetch = (async () => {
		throw new Error('connection refused');
	}) as typeof fetch;
	assert.equal(await service.isAvailable(), false);
});

test('a foreign message is detected', () => {
	const service = new LibreTranslateService(silentLogger);

	assert.equal(service.detectForeignLanguage(FRENCH, 'en')?.language, 'fr');
});

test('a message in the expected language is not foreign', () => {
	const service = new LibreTranslateService(silentLogger);

	assert.equal(service.detectForeignLanguage(ENGLISH, 'en'), null);
});

test('slang, short text and span-only text are not translated unprompted', () => {
	const service = new LibreTranslateService(silentLogger);

	assert.equal(service.detectForeignLanguage('lol idk man', 'en'), null);
	assert.equal(service.detectForeignLanguage('salut', 'en'), null);
	assert.equal(service.detectForeignLanguage('<@123456789> 🎉 https://example.com/some/long/link', 'en'), null);
});

test('mentions do not disturb detection', () => {
	const service = new LibreTranslateService(silentLogger);

	assert.equal(service.detectForeignLanguage(`<@123456789> ${FRENCH} <:pepe:987654321>`, 'en')?.language, 'fr');
});
