// LAN discovery for TV clients (#1691): on by default, private sources only, a reply never larger than its probe,
// a per-source rate limit, malformed probes ignored, and nothing secret in the reply.
import { test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
	DISCOVERY_PORT,
	MAX_PROBE_BYTES,
	PROBE_MAGIC,
	RATE_MAX,
	RATE_WINDOW_MS,
	SourceLimiter,
	answer,
	discoveryConfig,
	instanceId,
	isPrivateSource,
	isProbe,
	replyBytes,
	serverName,
	startDiscovery
} from '$lib/server/discovery';

const info = { id: '0b5c1f3e-6f1d-4c6a-9e2a-3d1f8c2b7a10', name: 'Living room', port: 3000, version: '0.1.0' };
const reply = replyBytes(info);
const enc = (s: string) => new TextEncoder().encode(s);
/** A probe padded with spaces to `len` bytes, as a client sends it. */
const probe = (len = reply.length) => enc(PROBE_MAGIC.padEnd(len, ' '));

test('on by default; ENCORE_DISCOVERY=0 turns it off; the port defaults to 7368, not 7359', () => {
	expect(discoveryConfig({})).toEqual({ enabled: true, port: 7368 });
	expect(DISCOVERY_PORT).not.toBe(7359);
	expect(discoveryConfig({ ENCORE_DISCOVERY: '' }).enabled).toBe(true);
	expect(discoveryConfig({ ENCORE_DISCOVERY: '1' }).enabled).toBe(true);
	expect(discoveryConfig({ ENCORE_DISCOVERY: '0' }).enabled).toBe(false);
	expect(discoveryConfig({ ENCORE_DISCOVERY_PORT: '7400' }).port).toBe(7400);
	for (const bad of ['0', '65536', '-1', '7a', ' '])
		expect(discoveryConfig({ ENCORE_DISCOVERY_PORT: bad }).port).toBe(7368);
});

test('off opens nothing', async () => {
	expect(await startDiscovery({ env: { ENCORE_DISCOVERY: '0' }, hostname: '127.0.0.1', info, port: 0 })).toBeNull();
});

test('only private, carrier-grade NAT, link-local and loopback sources are answered', () => {
	for (const ok of [
		'10.0.0.5',
		'172.16.0.1',
		'172.31.255.255',
		'192.168.1.20',
		'100.64.0.1',
		'100.127.255.254',
		'169.254.10.10',
		'127.0.0.1',
		'::ffff:192.168.1.20',
		'::1',
		'fc00::1',
		'fd12:3456::1',
		'fe80::1%eth0'
	])
		expect([ok, isPrivateSource(ok)]).toEqual([ok, true]);
	for (const no of [
		'8.8.8.8',
		'172.15.0.1',
		'172.32.0.1',
		'100.63.0.1',
		'100.128.0.1',
		'192.169.0.1',
		'2001:db8::1',
		'2606:4700::1111',
		'::ffff:8.8.8.8',
		'::',
		'not-an-ip',
		''
	])
		expect([no, isPrivateSource(no)]).toEqual([no, false]);
	expect(answer(probe(), '8.8.8.8', reply, new SourceLimiter(), 0)).toBeNull();
	expect(answer(probe(), '192.168.1.20', reply, new SourceLimiter(), 0)).toEqual(reply);
});

test('the reply is never larger than the probe: a short probe gets nothing', () => {
	const limiter = new SourceLimiter();
	expect(answer(probe(reply.length - 1), '192.168.1.20', reply, limiter, 0)).toBeNull();
	expect(answer(enc(PROBE_MAGIC), '192.168.1.20', reply, limiter, 0)).toBeNull();
	const out = answer(probe(reply.length), '192.168.1.20', reply, limiter, 0)!;
	expect(out.length).toBeLessThanOrEqual(reply.length);
	// A long name is cut, so the reply stays small whatever the host is called.
	const longest = replyBytes({ ...info, name: serverName({ ENCORE_SERVER_NAME: 'x'.repeat(500) }) });
	expect(longest.length).toBeLessThan(MAX_PROBE_BYTES);
});

test('a source is rate-limited: RATE_MAX answers per window, others unaffected, and the window passes', () => {
	const limiter = new SourceLimiter();
	const ask = (src: string, at: number) => answer(probe(), src, reply, limiter, at);
	for (let i = 0; i < RATE_MAX; i++) expect(ask('192.168.1.20', i)).not.toBeNull();
	expect(ask('192.168.1.20', RATE_MAX)).toBeNull();
	expect(ask('192.168.1.21', RATE_MAX)).not.toBeNull();
	expect(ask('192.168.1.20', RATE_WINDOW_MS + RATE_MAX)).not.toBeNull();
});

test('the limiter remembers at most 1,024 sources and forgets the oldest first', () => {
	const tracked = 1024;
	const extra = 3;
	const limiter = new SourceLimiter();
	const src = (i: number) => `10.0.${i >> 8}.${i & 255}`;
	// Every source used up its window, so a remembered one is refused and a forgotten one is answered again.
	for (let i = 0; i < tracked + extra; i++) for (let n = 0; n < RATE_MAX; n++) limiter.allow(src(i), 0);
	// The newest 1,024 are all still held, oldest first, so none of these checks evicts another.
	for (let i = extra; i < tracked + extra; i++) expect([i, limiter.allow(src(i), 1)]).toEqual([i, false]);
	for (let i = 0; i < extra; i++) expect([i, limiter.allow(src(i), 1)]).toEqual([i, true]);
});

test('a probe that is malformed or oversized is ignored', () => {
	const limiter = new SourceLimiter();
	const pad = (s: string) => enc(s.padEnd(reply.length, ' '));
	for (const bad of [
		pad('ENCORE_DISCOVER 2'),
		pad('encore_discover 1'),
		pad(' ENCORE_DISCOVER 1'),
		pad(`${PROBE_MAGIC} hello`),
		pad('M-SEARCH * HTTP/1.1'),
		new Uint8Array(reply.length),
		new Uint8Array(0)
	]) {
		expect(isProbe(bad)).toBe(false);
		expect(answer(bad, '192.168.1.20', reply, limiter, 0)).toBeNull();
	}
	expect(isProbe(probe(MAX_PROBE_BYTES))).toBe(true);
	expect(answer(probe(MAX_PROBE_BYTES + 1), '192.168.1.20', reply, limiter, 0)).toBeNull();
	// NULs and line ends are padding too.
	expect(isProbe(enc(`${PROBE_MAGIC}\n\0\0\r\n`))).toBe(true);
});

test('the reply carries the service, where the HTTP listener is and nothing else, and never echoes the probe', () => {
	const body = JSON.parse(new TextDecoder().decode(reply));
	expect(body).toEqual({
		service: 'encore',
		v: 1,
		id: info.id,
		name: 'Living room',
		port: 3000,
		version: '0.1.0',
		tv: '/tv'
	});
	const sent = enc(`${PROBE_MAGIC}${' '.repeat(reply.length)}`);
	expect(answer(sent, '10.0.0.5', reply, new SourceLimiter(), 0)).toBe(reply);
});

test('the server name is ENCORE_SERVER_NAME, else the host name, printable and capped', () => {
	expect(serverName({ ENCORE_SERVER_NAME: 'Living room' }, () => 'box')).toBe('Living room');
	expect(serverName({}, () => 'box')).toBe('box');
	expect(serverName({ ENCORE_SERVER_NAME: '  ' }, () => 'box')).toBe('box');
	expect(serverName({ ENCORE_SERVER_NAME: 'a\nb\u0007​c' }, () => 'box')).toBe('abc');
	expect(serverName({ ENCORE_SERVER_NAME: '🎤'.repeat(100) })).toBe('🎤'.repeat(31));
	expect(serverName({ ENCORE_SERVER_NAME: 'x'.repeat(60) + '\u{1F1FA}\u{1F1F8}' })).toBe('x'.repeat(60));
	expect(serverName({}, () => '')).toBe('Encore');
});

test('the instance id is made once and kept', () => {
	const dir = mkdtempSync(join(tmpdir(), 'encore-disc-'));
	try {
		const id = instanceId(dir);
		expect(id).toMatch(/^[0-9a-f-]{36}$/);
		expect(instanceId(dir)).toBe(id);
		expect(readFileSync(join(dir, 'instance-id'), 'utf8').trim()).toBe(id);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('loopback: a probe gets one reply with the right port and version, a short one gets none', async () => {
	const started = (await startDiscovery({ env: {}, hostname: '127.0.0.1', info, port: 0 }))!;
	const got: Uint8Array[] = [];
	const client = await Bun.udpSocket({
		hostname: '127.0.0.1',
		socket: { data: (_s, data) => void got.push(new Uint8Array(data)) }
	});
	try {
		client.send(probe(reply.length - 1), started.port, '127.0.0.1');
		client.send(probe(reply.length + 40), started.port, '127.0.0.1');
		for (let i = 0; i < 50 && got.length === 0; i++) await Bun.sleep(20);
		await Bun.sleep(100);
		expect(got).toHaveLength(1);
		const body = JSON.parse(new TextDecoder().decode(got[0]!));
		expect(body).toMatchObject({ service: 'encore', v: 1, port: 3000, version: '0.1.0', tv: '/tv' });
		expect(got[0]!.length).toBeLessThanOrEqual(reply.length + 40);
	} finally {
		client.close();
		started.stop();
	}
});

test("the reply's version is the build's (#4134), and the longest reply still fits a probe", () => {
	const server = readFileSync(join(resolve(import.meta.dir, '../../..'), 'server.ts'), 'utf8');
	expect(server).toMatch(/startDiscovery\(\{[\s\S]*?version: releaseVersion\(\)/);
	expect(server).not.toMatch(/from '\.\/package\.json'/);
	// The longest name serverName keeps (63 three-byte characters) and the longest version releaseVersion keeps (64).
	const longest = replyBytes({ id: info.id, name: '語'.repeat(63), port: 65535, version: 'v'.padEnd(64, '9') });
	expect(longest.length).toBeLessThanOrEqual(MAX_PROBE_BYTES);
	expect(serverName({ ENCORE_SERVER_NAME: '語'.repeat(80) })).toBe('語'.repeat(63));
});
