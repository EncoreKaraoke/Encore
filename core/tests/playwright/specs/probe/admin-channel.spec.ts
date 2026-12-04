// ENC-API-092 (D-45) on a real build: an admin signed in at the door opens `/ws?role=admin` from the page, says hello
// and gets the AdminSnapshot; `GET /api/admin/snapshot` is the same over HTTP, and 401 without a session. Signing out
// closes the open socket with 4401 within a window.
import { test, expect } from '../../world/fixtures';

test('ENC-API-092: a signed-in admin hears the snapshot on hello; signing out closes the socket with 4401', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	// A joined phone without an admin session: 403 admin_only (D-46).
	expect((await page.request.get('/api/admin/snapshot')).status()).toBe(403);
	await world.becomeHost(page);
	const http = (await (await page.request.get('/api/admin/snapshot')).json()) as {
		ok: boolean;
		data: { session: { via: string }; needsYou: { kind: string }[] };
	};
	expect(http.ok).toBe(true);
	expect(http.data.session.via).toBe('key');

	const heard = await page.evaluate(
		() =>
			new Promise<{ t: string; via?: string; kinds?: string[] }>((resolve, reject) => {
				const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws?role=admin`);
				(window as unknown as { adminWs: WebSocket }).adminWs = ws;
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onerror = () => reject(new Error('admin socket refused'));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data));
					resolve({ t: f.t, via: f.room?.session?.via, kinds: f.room?.needsYou?.map((i: { kind: string }) => i.kind) });
				};
			})
	);
	expect(heard.t).toBe('snapshot');
	expect(heard.via).toBe('key');
	// No worker is connected in this world: the box can't make songs, and Needs you says so first.
	expect(heard.kinds?.[0]).toBe('no-worker');

	const closed = page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				(window as unknown as { adminWs: WebSocket }).adminWs.onclose = (e) => resolve(e.code);
			})
	);
	expect((await page.request.delete('/api/admin/session')).ok()).toBe(true);
	expect(await closed).toBe(4401);
});
