// #3957: one way in. Every phone frame is a D-01 envelope through parseClientFrame; the old `queue:command` intake,
// which skipped it and copied the client's entry fields into state, is gone. server.ts is the Bun.serve entry with no
// unit harness, so this reads what it routes a frame with no `t` to: the TV's own frames, and nothing else.
import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { at, read, socketSource, stripComments } from '$test';

test('#3957: a frame with no `t` reaches only the TV channel; no phone intake is left to apply it', () => {
	const server = stripComments(read('server.ts'));
	expect(server).toMatch(/room\.envelope\(ws, decoded, deps\)/);
	expect(server).toMatch(/\btv\.message\(ws, evt, deps\)/);
	expect(server).not.toMatch(/createPhoneChannel|phone\.message/);
	expect(existsSync(at('src/lib/server/ws/phone.ts'))).toBe(false);
});

test('#3957: no socket handler, and no client event type, names `queue:command`', () => {
	expect(stripComments(socketSource())).not.toContain('queue:command');
	expect(stripComments(read('src/lib/contract/core/events.ts'))).not.toContain('queue:command');
});
