// #3813: core's own Bun.serve caps a request body and a /ws frame. The adapter's BODY_SIZE_LIMIT lives only in its
// own server, which core never runs, so the cap has to be on core's listener. server.ts is read as text: importing it
// would start the box.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MAX_BODY_BYTES, MAX_FRAME_BYTES } from '$lib/server/http/limits';

const CORE = resolve(import.meta.dir, '../../..');
const server = readFileSync(join(CORE, 'server.ts'), 'utf8');
const listener = server.slice(server.indexOf('Bun.serve<SocketData>({'));
const socket = listener.slice(listener.indexOf('websocket: {'));

test("core's listener passes its body cap, and its socket its frame cap", () => {
	expect(listener.slice(0, listener.indexOf('async fetch('))).toContain('maxRequestBodySize: MAX_BODY_BYTES');
	expect(socket.slice(0, socket.indexOf('open(ws)'))).toContain('maxPayloadLength: MAX_FRAME_BYTES');
});

test("both caps sit far under Bun's defaults (128 MiB body, 16 MiB frame) and over any real request", () => {
	for (const cap of [MAX_BODY_BYTES, MAX_FRAME_BYTES]) {
		expect(cap).toBeLessThanOrEqual(1024 * 1024);
		expect(cap).toBeGreaterThanOrEqual(256 * 1024);
	}
});

test('the adapter caps bodies only in its own server, which core does not import', () => {
	const dist = join(CORE, 'node_modules/svelte-adapter-bun/dist/files');
	expect(readFileSync(join(dist, 'index.js'), 'utf8')).toContain('maxRequestBodySize');
	expect(readFileSync(join(dist, 'handler.js'), 'utf8')).not.toContain('maxRequestBodySize');
	expect(server).toContain("import('./build/handler.js')");
});
