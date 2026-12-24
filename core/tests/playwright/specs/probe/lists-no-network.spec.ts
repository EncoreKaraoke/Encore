// #6103: outside lists on a box with no internet, as every probe core is. Providers an admin turned on are asked,
// fail fast, and answer with no list that needed a call (browse, shelves) or a retryable 503 (opening one); the
// admin sees them down; the room carries on.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';

test('outside lists with no network: empty lists, a retryable 503, down in admin, and Discover still up', async ({
	world
}) => {
	const phone = await world.openPhone('Maya');
	await world.becomeHost(phone);
	for (const id of ['deezer', 'listenbrainz'])
		expect((await phone.request.put('/api/admin/lists', { data: { id, on: true } })).status(), id).toBe(200);

	const started = Date.now();
	const browse = await phone.request.get('/api/lists?limit=5');
	expect(browse.status()).toBe(200);
	// Deezer's lists need a call, so none come. ListenBrainz's week chart is a virtual list: it costs no call
	// until it is opened.
	const refs = (await browse.json()).data as { id: string; provider: string }[];
	expect(refs.map((r) => r.provider)).not.toContain('deezer');
	const shelves = await phone.request.get('/api/lists/shelves');
	expect(shelves.status()).toBe(200);
	expect(JSON.stringify((await shelves.json()).data)).not.toContain('"deezer"');
	for (const id of [...refs.map((r) => r.id), 'deezer:playlist:1']) {
		const list = await phone.request.get(`/api/lists/${id}`);
		expect(list.status(), id).toBe(503);
		expect(await list.json()).toMatchObject({ ok: false, code: 'provider_down', retryable: true });
	}
	// A dead network fails at once; nothing waits out a timeout per provider.
	expect(Date.now() - started).toBeLessThan(10_000);

	const admin = (await (await world.hostGet('/api/admin/lists')).json()) as {
		data: { id: string; on: boolean; health?: string }[];
	};
	expect(admin.data.find((p) => p.id === 'deezer')).toMatchObject({ on: true, health: 'down' });
	// They stay on and offered: the network coming back needs no admin.
	expect((await (await phone.request.get('/api/lists/options')).json()).data.kinds).toContain('editorial');

	await phone.goto('/');
	await expect(phone.locator(SEL.discover)).toBeVisible();
});
