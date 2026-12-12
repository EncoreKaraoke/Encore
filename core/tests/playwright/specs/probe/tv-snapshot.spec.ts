// ENC-API-060 (03 D-21, TV-44, #1791) over a built core: a /ws?role=tv hello gets the TvSnapshot, with the server's
// scene, the QR as one SVG path and the join address from the TV's own request; a phone still gets the RoomSnapshot.
import { test, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NO_LAN, startCore, TEST_LAN, type Core } from '../../world/core';
import { HELLO } from '../../world/frames';

let core: Core;
let mediaDir: string;

test.beforeAll(async () => {
	mediaDir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	core = await startCore({ mediaDir });
});

test.afterAll(async () => {
	await core?.stop();
	rmSync(mediaDir, { recursive: true, force: true });
});

type Snapshot = { t: string; room: Record<string, unknown> & { room?: Record<string, unknown> } };

async function snapshotOf(role: string, at: Core = core): Promise<Snapshot> {
	const ws = new WebSocket(`${at.baseURL.replace(/^http/, 'ws')}/ws?role=${role}`);
	const frames: Snapshot[] = [];
	ws.on('message', (m) => frames.push(JSON.parse(String(m))));
	await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
	ws.send(HELLO);
	await expect.poll(() => frames.some((f) => f.t === 'snapshot'), { timeout: 5_000 }).toBe(true);
	ws.close();
	return frames.find((f) => f.t === 'snapshot')!;
}

test('a TV hello gets the TvSnapshot; a phone hello still gets the RoomSnapshot', async () => {
	const tv = (await snapshotOf('tv')).room;
	for (const key of ['screen', 'room', 'scene', 'here', 'people', 'line', 'now', 'nextUp', 'notices', 'extras'])
		expect(tv, key).toHaveProperty(key);
	expect(tv).not.toHaveProperty('me');
	// An empty room: nobody here, so the TV invites people in.
	expect(tv.scene).toBe('attract');
	const room = tv.room as { joinUrl: string; address: string; qrSvg: string; code: string };
	// This TV reached the box at loopback, so the QR opens the box's LAN address instead, with the room's code (#3893).
	const lan = `${TEST_LAN}:${new URL(core.baseURL).port}`;
	expect(room.joinUrl).toBe(`http://${lan}/join/${encodeURIComponent(room.code)}`);
	// The address as people type it, with no scheme (DL-BLD-87).
	expect(room.address).toBe(lan);
	expect(room.qrSvg.match(/<svg/g)?.length).toBe(1);
	expect(room.qrSvg.match(/<path/g)?.length).toBe(1);

	const phone = (await snapshotOf('phone')).room;
	expect(phone).toHaveProperty('me');
	expect(phone).not.toHaveProperty('scene');
});

test('#5273: on a box with only loopback, the TV gets no QR and no address', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	const lone = await startCore({ mediaDir: dir, env: NO_LAN });
	try {
		const tv = (await snapshotOf('tv', lone)).room;
		const room = tv.room as { address: null; qrSvg: null; joinUrl: null; code: string };
		// TVS-52: null, never an empty string.
		expect([room.qrSvg, room.joinUrl, room.address]).toEqual([null, null, null]);
		expect(room.code).not.toBe('');
	} finally {
		await lone.stop();
		rmSync(dir, { recursive: true, force: true });
	}
});
