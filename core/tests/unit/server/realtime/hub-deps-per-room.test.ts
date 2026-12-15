// #5430 slice 3: a socket builds the room's hub hooks once; a frame swaps in only its sender.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-5430-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp, buildHubDeps, forActor, serverHub } = await import('$lib/server/app');

afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const app = getApp();
const seen: string[] = [];
const room = buildHubDeps(app, {
	broadcast: () => {},
	actorSingerId: undefined,
	listOnline: () => ['jo'],
	listAway: () => [],
	seenOp: () => false,
	hasOp: () => false
});

test("a frame keeps the room's hooks and carries only its own sender", () => {
	const jo = forActor(app, room, {
		actorSingerId: 'jo',
		seenOp: (id) => (seen.push(id), false),
		hasOp: () => true
	});
	// The room's hooks are the same functions, not rebuilt per frame.
	expect(jo.listOnline).toBe(room.listOnline);
	expect(jo.onTurnEnded).toBe(room.onTurnEnded);
	expect(jo.now).toBe(room.now);
	// The sender's own keys are new.
	expect(jo.actorSingerId).toBe('jo');
	expect(room.actorSingerId).toBeUndefined();
	expect(jo.seenOp?.('op-1')).toBe(false);
	expect(seen).toEqual(['op-1']);
	expect(jo.hasOp?.('op-1')).toBe(true);
	expect(room.hasOp?.('op-1')).toBe(false);
	// No host in the room: nobody is host, the sender included.
	expect(jo.isHost?.()).toBe(false);
	expect(jo.roomGate).not.toBe(room.roomGate);
});

test("a server-side change reuses the app's hooks too, and only its actor is per call", () => {
	const a = serverHub(app);
	const b = serverHub(app, 'jo');
	expect(b.onTurnEnded).toBe(a.onTurnEnded);
	expect(b.listOnline).toBe(a.listOnline);
	expect([a.actorSingerId, b.actorSingerId]).toEqual([undefined, 'jo']);
	expect(b.seenOp?.('op-2')).toBe(false);
	// A harness that swaps in its own state gets hooks over that state, never the old one.
	const was = app.state;
	try {
		app.state = Object.create(was);
		const c = serverHub(app);
		expect(c.state).toBe(app.state);
		expect(c.onTurnEnded).not.toBe(a.onTurnEnded);
	} finally {
		app.state = was;
	}
	expect(serverHub(app).state).toBe(was);
});
