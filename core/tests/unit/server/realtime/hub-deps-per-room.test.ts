// #5430 slice 3: a socket builds the room's hub hooks once; a frame swaps in only its sender.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-5430-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp, buildHubDeps, forActor } = await import('$lib/server/app');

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
