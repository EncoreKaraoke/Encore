// ENC-NGW-009: the room's join code (and so its join link) goes only to phones in that room, as the TV shows it
// there. A socket from outside the room, an un-joined phone, is never told it, in its snapshot or a later delta.
import { test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCore, type Core } from '../../playwright/world/core';

let core: Core;
let mediaDir: string;

beforeAll(async () => {
	mediaDir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	core = await startCore({ mediaDir });
}, 90_000);

afterAll(async () => {
	await core?.stop();
	rmSync(mediaDir, { recursive: true, force: true });
});

/** Waits for what the core sends: the deadline only names a hang. */
async function until(ok: () => boolean, what: string, ms = 10_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(5);
	}
}

test('an un-joined phone socket is never sent the room code', async () => {
	const ws = new WebSocket(`${core.baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
	const raw: string[] = [];
	ws.onmessage = (m) => raw.push(String(m.data));
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => raw.some((f) => JSON.parse(f).t === 'snapshot'), 'the hello snapshot');
	ws.close();
	const snap = JSON.parse(raw.find((f) => JSON.parse(f).t === 'snapshot') ?? '{}');
	expect(snap.room?.room).toBeDefined();
	expect(snap.room.room.code ?? '').toBe('');
});
