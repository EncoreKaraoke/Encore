// #6104: the lists service's API. Host, Origin and token are checked before any route, in that order; a provider is
// off until it is turned on; a list comes back with its tracks unmatched; a dead provider is a retryable 503.
import { expect, test } from 'bun:test';
import { Catalog } from '../src/catalog';
import { api, PUT_BODY_MAX } from '../src/http';
import { ProviderError, type ListProvider, type ProviderList } from '../src/types';

const TOKEN = 'a-long-enough-test-token-0123456789';

const LIST: ProviderList = { key: 'mix:1', kind: 'chart', title: 'Mix', sourceUrl: 'https://example.test/mix/1' };
const fake: ListProvider = {
	info: {
		id: 'fake',
		name: 'Fake',
		hosts: ['example.test'],
		capabilities: { kinds: ['chart'], byTag: false, byRegion: false, trackIds: ['duration'] },
		auth: { kind: 'none', env: [], required: false },
		limits: {},
		terms: {
			listTtlSec: 60,
			persist: false,
			images: false,
			attribution: { text: 'Fake', url: 'https://example.test', linkEachTrack: false },
			termsUrl: 'https://example.test/terms'
		}
	},
	browse: async () => [LIST],
	tracks: async (key) => {
		if (key === 'down:1') throw new ProviderError('down');
		return key === 'mix:1'
			? {
					list: LIST,
					tracks: [{ title: 'Song', artist: 'Band', durationSec: 200, sourceUrl: 'https://example.test/t/1' }]
				}
			: null;
	}
};

function service(onJson: string | null = null) {
	let stored = onJson;
	const catalog = new Catalog([fake], {
		host: { fetch: () => Promise.reject(new Error('no network')), now: Date.now, env: {}, sleep: async () => {} },
		now: Date.now,
		on: { read: () => stored, write: (j) => void (stored = j) }
	});
	const call = api({ catalog, token: TOKEN, allowedHosts: 'box.example', version: 'test' });
	const req = (path: string, init: RequestInit & { host?: string } = {}) => {
		const headers = new Headers(init.headers);
		headers.set('host', init.host ?? '127.0.0.1:3100');
		if (!headers.has('authorization')) headers.set('authorization', `Bearer ${TOKEN}`);
		return call(new Request(`http://127.0.0.1:3100${path}`, { ...init, headers }));
	};
	return { req, stored: () => stored };
}

const body = async (r: Response) => (await r.json()) as Record<string, unknown>;

test('no token, a wrong one, or one in the query string: 401 with a Bearer challenge, before any route', async () => {
	const { req } = service();
	for (const auth of ['', 'Bearer nope', `Basic ${TOKEN}`, `Bearer ${TOKEN}x`]) {
		const r = await req('/v1/providers', { headers: { authorization: auth } });
		expect(r.status, auth).toBe(401);
		expect(r.headers.get('www-authenticate')).toBe('Bearer');
		expect(await body(r)).toEqual({ error: { code: 'unauthorized' } });
	}
	expect((await req(`/v1/providers?token=${TOKEN}`, { headers: { authorization: '' } })).status).toBe(401);
	expect((await req('/nowhere', { headers: { authorization: '' } })).status).toBe(401);
});

test('a Host it never chose is refused, and so is anything a browser sends', async () => {
	const { req } = service();
	for (const host of ['evil.example', 'evil.example:3100', '', 'a b', 'box.example.evil'])
		expect((await req('/v1/health', { host })).status, host).toBe(421);
	for (const host of ['127.0.0.1:3100', '[::1]:3100', 'localhost', 'lists:3100', 'box.example', '192.168.1.20'])
		expect((await req('/v1/health', { host })).status, host).toBe(200);
	const fromPage = await req('/v1/health', { headers: { origin: 'http://127.0.0.1:3100' } });
	expect(fromPage.status).toBe(403);
});

test('health, and every provider off until it is turned on', async () => {
	const { req, stored } = service();
	expect(await body(await req('/v1/health'))).toEqual({
		ok: true,
		version: 'test',
		providers: [{ id: 'fake', ok: true }]
	});
	const [p] = (await (await req('/v1/providers')).json()) as Record<string, unknown>[];
	expect(p).toMatchObject({ id: 'fake', on: false, keySet: false, keyRequired: false });
	expect(await (await req('/v1/lists')).json()).toEqual([]);
	expect((await req('/v1/lists/fake:mix:1')).status).toBe(404);

	const put = (on: unknown, type = 'application/json') =>
		req('/v1/providers/fake', { method: 'PUT', headers: { 'content-type': type }, body: JSON.stringify(on) });
	expect((await put({ on: true })).status).toBe(204);
	expect(stored()).toBe('["fake"]');
	expect((await put({ on: true }, 'text/plain')).status).toBe(400);
	for (const bad of [{ on: 'yes' }, { on: true, extra: 1 }, [true], null]) expect((await put(bad)).status).toBe(400);
	expect(
		(
			await req('/v1/providers/other', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: '{"on":true}'
			})
		).status
	).toBe(404);
	expect((await req('/v1/providers', { method: 'POST' })).status).toBe(405);
});

test('a PUT body past 1 KiB is refused, declared or not, and nothing is turned on', async () => {
	const { req, stored } = service();
	const put = (body: string, headers: Record<string, string> = {}) =>
		req('/v1/providers/fake', {
			method: 'PUT',
			headers: { 'content-type': 'application/json', ...headers },
			body
		});
	const padded = `{"on":true${' '.repeat(PUT_BODY_MAX)}}`;
	expect((await put(padded)).status).toBe(413);
	expect((await put('{"on":true}', { 'content-length': String(PUT_BODY_MAX + 1) })).status).toBe(413);
	expect(stored()).toBeNull();
	expect((await put('{"on":true}')).status).toBe(204);
});

test('options: what the providers that are on can make', async () => {
	expect(await (await service().req('/v1/options')).json()).toEqual({
		kinds: [],
		byRegion: false,
		byTag: false,
		providers: []
	});
	const on = await (await service('["fake"]').req('/v1/options')).json();
	expect(on).toEqual({
		kinds: ['chart'],
		byRegion: false,
		byTag: false,
		providers: [{ id: 'fake', name: 'Fake', kinds: ['chart'], byRegion: false, byTag: false }]
	});
});

test('lists and one list, its tracks as the provider has them; a dead provider is a 503', async () => {
	const { req } = service('["fake"]');
	const lists = (await (await req('/v1/lists?kind=chart&limit=5')).json()) as Record<string, unknown>[];
	expect(lists.map((l) => l.id)).toEqual(['fake:mix:1']);
	for (const q of ['kind=nope', 'limit=0', 'limit=51', 'region=JPN', 'provider=Bad!'])
		expect((await req(`/v1/lists?${q}`)).status, q).toBe(400);

	const one = await body(await req('/v1/lists/fake:mix:1'));
	expect(one.tracks).toEqual([
		{ position: 0, title: 'Song', artist: 'Band', durationSec: 200, sourceUrl: 'https://example.test/t/1' }
	]);
	expect((await req('/v1/lists/fake:nope')).status).toBe(404);
	expect((await req('/v1/lists/%E0%A4%A')).status).toBe(400);
	const down = await req('/v1/lists/fake:down:1');
	expect(down.status).toBe(503);
	expect(down.headers.get('retry-after')).toBe('30');
	expect(await body(down)).toEqual({ error: { code: 'provider_down' } });
});
