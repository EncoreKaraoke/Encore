// mDNS (#1781): the DNS-safe name and its -2 suffix, which interfaces are advertised, the on-link private source filter,
// the rate limit, conflicts and the simultaneous-probe tie, and that off opens nothing.
import { afterEach, test, expect, mock, spyOn } from 'bun:test';
import type { NetworkInterfaceInfo } from 'node:os';
import type { MdnsPacket, MulticastDns } from 'multicast-dns';
import { EventEmitter } from 'node:events';
import { SourceLimiter, RATE_MAX } from '$lib/server/discovery';
import {
	MDNS_PORT,
	RECHECK_MS,
	candidate,
	claimFor,
	conflicts,
	isSocketError,
	linkOf,
	nextFree,
	ownLabel,
	mdnsConfig,
	mdnsHost,
	mdnsHostFor,
	mdnsLabel,
	mdnsLinks,
	probePacket,
	records,
	reply,
	startMdns,
	tiebreak,
	type Link
} from '$lib/server/mdns';

// A spy left by a failed assertion would swallow every later test's warnings (#2197).
afterEach(() => mock.restore());

const nic = (address: string, extra: Partial<NetworkInterfaceInfo> = {}) =>
	({
		address,
		family: address.includes(':') ? 'IPv6' : 'IPv4',
		internal: false,
		netmask: address.includes(':') ? 'ffff:ffff:ffff:ffff::' : '255.255.255.0',
		mac: '00:00:00:00:00:00',
		cidr: null,
		...extra
	}) as NetworkInterfaceInfo;
const IFACES = {
	lo: [nic('127.0.0.1', { internal: true }), nic('::1', { internal: true })],
	eth0: [nic('192.168.1.20'), nic('fe80::1'), nic('2001:db8::20')],
	docker0: [nic('172.17.0.1', { netmask: '255.255.0.0' })],
	tailscale0: [nic('100.101.1.2', { netmask: '255.255.255.255' })],
	wan0: [nic('203.0.113.9')]
};
const LINK: Link = { v4: '192.168.1.20', netmask: '255.255.255.0', v6: [] };
const claim = claimFor('encore', 3000);
const ask = (type = 'A', name = 'encore.local', klass = 'IN'): MdnsPacket => ({
	type: 'query',
	id: 7,
	questions: [{ name, type, class: klass }]
});
const from = (address: string, port = MDNS_PORT) => ({ address, port });
const answer = (q: MdnsPacket, src = from('192.168.1.30'), limiter = new SourceLimiter(), at = 0, seen = new Map()) =>
	reply(q, src, claim, [LINK], limiter, at, seen);

test('on by default; ENCORE_MDNS=0 turns it off', () => {
	expect(mdnsConfig({}).enabled).toBe(true);
	expect(mdnsConfig({ ENCORE_MDNS: '1' }).enabled).toBe(true);
	expect(mdnsConfig({ ENCORE_MDNS: ' 0 ' }).enabled).toBe(false);
});

test('off opens nothing, and a loopback or IPv6-only HOST leaves nothing to advertise', async () => {
	let read = 0;
	const interfaces = () => (read++, IFACES);
	const off = { env: { ENCORE_MDNS: '0' }, hostname: '0.0.0.0', port: 3000, primary: () => '192.168.1.20', interfaces };
	expect(await startMdns(off)).toBeNull();
	expect(read).toBe(0);
	for (const hostname of ['127.0.0.1', 'localhost', '::1', '203.0.113.9', '192.168.9.9', 'fe80::1'])
		expect(await startMdns({ env: {}, hostname, port: 3000, primary: () => hostname, interfaces })).toBeNull();
	// No LAN address for the TV to show (a Docker bridge's 172.16/12 only): nothing to advertise.
	expect(await startMdns({ env: {}, hostname: '0.0.0.0', port: 3000, primary: () => null, interfaces })).toBeNull();
	expect(mdnsHost()).toBeNull();
});

test('the name is ENCORE_SERVER_NAME as one DNS label, else encore', () => {
	expect(mdnsLabel({})).toBe('encore');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: '' })).toBe('encore');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: 'Living room' })).toBe('living-room');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: "  Ana's Café!! " })).toBe('ana-s-cafe');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: 'Encore.Lan' })).toBe('encore-lan');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: '🎤🎤' })).toBe('encore');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: '---' })).toBe('encore');
	expect(mdnsLabel({ ENCORE_SERVER_NAME: 'a\nb\u0007c' })).toBe('a-b-c');
	const long = mdnsLabel({ ENCORE_SERVER_NAME: 'x'.repeat(62) + ' y' });
	expect(long).toBe('x'.repeat(62));
	expect(long).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/);
});

test('a taken name gets -2, -3, ... and stays one 63-character label', () => {
	expect(candidate('encore', 1)).toBe('encore');
	expect(candidate('encore', 2)).toBe('encore-2');
	expect(candidate('encore', 12)).toBe('encore-12');
	const long = 'a'.repeat(61) + '-b';
	expect(candidate(long, 2)).toBe('a'.repeat(61) + '-2');
	expect(candidate('a'.repeat(63), 10)).toHaveLength(63);
	// A cut that ends on a dash drops it, so the label never holds `--`.
	expect(candidate('a'.repeat(60) + '-bc', 2)).toBe('a'.repeat(60) + '-2');
});

test('advertised: the primary LAN address only; IPv6 only when HTTP listens on it; a specific HOST is its own', () => {
	const P = '192.168.1.20';
	expect(mdnsLinks('0.0.0.0', P, IFACES)).toEqual([LINK]);
	expect(mdnsLinks('', P, IFACES)).toEqual([LINK]);
	expect(mdnsLinks('::', P, IFACES)).toEqual([{ ...LINK, v6: ['fe80::1'] }]);
	expect(mdnsLinks(P, P, IFACES)).toEqual([LINK]);
	for (const host of ['127.0.0.1', 'localhost', '203.0.113.9', '10.0.0.1', '::1', 'fe80::1'])
		expect([host, mdnsLinks(host, host, IFACES)]).toEqual([host, []]);
	expect(mdnsLinks('0.0.0.0', null, IFACES)).toEqual([]);
	expect(mdnsLinks('0.0.0.0', '203.0.113.9', IFACES)).toEqual([]);
	expect(mdnsLinks('192.168.1.20', '172.17.0.1', IFACES)).toEqual([]);
});

test('a box on Docker and Tailscale too: probes and announcements carry only the LAN address', () => {
	const links = mdnsLinks('0.0.0.0', '192.168.1.20', IFACES);
	const probeA = probePacket(claim, links).authorities!.filter((r) => r.type === 'A');
	expect(probeA.map((r) => r.data)).toEqual(['192.168.1.20']);
	const announced = links.flatMap((l) => records(claim, l)).filter((r) => r.type === 'A');
	expect(announced.map((r) => r.data)).toEqual(['192.168.1.20']);
	// A query from the Docker or Tailscale network gets nothing: only the LAN link answers.
	expect(reply(ask(), from('172.17.0.2'), claim, links, new SourceLimiter(), 0, new Map())).toBeNull();
	expect(reply(ask(), from('100.101.1.3'), claim, links, new SourceLimiter(), 0, new Map())).toBeNull();
});

test("the machine's own host name is never claimed: Encore starts at the next free name", () => {
	expect(ownLabel('Encore.lan')).toBe('encore');
	expect(ownLabel('mybox')).toBe('mybox');
	expect(nextFree('encore', 1, 'encore')).toBe(2);
	expect(nextFree('encore', 1, 'encore-2')).toBe(1);
	expect(nextFree('encore', 2, 'encore-2')).toBe(3);
	expect(nextFree('living-room', 1, 'mybox')).toBe(1);
});

test('socket errors fail closed; a datagram that is not DNS does not', () => {
	expect(isSocketError({ code: 'ENETDOWN' })).toBe(true);
	expect(isSocketError({ code: 'EADDRNOTAVAIL' })).toBe(true);
	expect(isSocketError({ code: 'ERR_OUT_OF_RANGE' })).toBe(false);
	expect(isSocketError({})).toBe(false);
});

test('the source filter: private IPv4 on one of our subnets only', () => {
	for (const ok of ['192.168.1.30', '192.168.1.255', '::ffff:192.168.1.30'])
		expect([ok, linkOf(ok, [LINK])]).toEqual([ok, LINK]);
	for (const no of ['192.168.2.30', '10.0.0.5', '127.0.0.1', '8.8.8.8', 'fe80::2', '::1', 'not-an-ip', ''])
		expect([no, linkOf(no, [LINK])]).toEqual([no, null]);
	// A public address is refused even when it sits on our own (public) subnet.
	expect(linkOf('203.0.113.10', [{ v4: '203.0.113.9', netmask: '255.255.255.0', v6: [] }])).toBeNull();
	expect(answer(ask(), from('8.8.8.8'))).toBeNull();
	expect(answer(ask(), from('192.168.2.30'))).toBeNull();
	expect(answer(ask(), from('192.168.1.30'))).not.toBeNull();
});

test('only our own names are answered, with the address, port and service type and nothing else', () => {
	expect(answer(ask('A', 'printer.local'))).toBeNull();
	expect(answer(ask('A', 'other-box.local'))).toBeNull();
	expect(answer(ask('AAAA'))).toBeNull(); // HOST 0.0.0.0: no IPv6 to give
	const a = answer(ask())!;
	expect(a.to).toBeNull();
	expect(a.packet.answers).toEqual([{ name: 'encore.local', type: 'A', ttl: 120, flush: true, data: '192.168.1.20' }]);
	const sd = answer(ask('PTR', '_http._tcp.local'))!;
	expect(sd.packet.answers!.map((r) => r.data)).toEqual(['encore._http._tcp.local']);
	expect(sd.packet.additionals!.map((r) => r.type).sort()).toEqual(['A', 'SRV', 'TXT']);
	expect(sd.packet.additionals!.find((r) => r.type === 'SRV')!.data).toMatchObject({
		port: 3000,
		target: 'encore.local'
	});
	// Every record the box can send, for every question: names, addresses, the port, an empty TXT.
	const all = records(claim, { ...LINK, v6: ['fe80::1'] });
	expect(JSON.stringify(all)).not.toMatch(/token|room|key|secret|\/tv/i);
	expect(all.find((r) => r.type === 'TXT')!.data).toEqual(['']);
});

test('a one-shot query (dig) gets a unicast reply with its id and a 10 s TTL; QU gets unicast to 5353', () => {
	const legacy = answer(ask(), from('192.168.1.30', 40000))!;
	expect(legacy.to).toEqual(from('192.168.1.30', 40000));
	expect(legacy.packet).toMatchObject({ id: 7, questions: ask().questions });
	expect(legacy.packet.answers![0]).toMatchObject({ ttl: 10, flush: false });
	const qu = answer(ask('A', 'encore.local', 'UNKNOWN_32769'))!;
	expect(qu.to).toEqual(from('192.168.1.30'));
});

test('rate-limited per source, and one record set is multicast at most once a second', () => {
	const limiter = new SourceLimiter();
	const legacy = (src: string, at: number) => answer(ask(), from(src, 40000), limiter, at);
	for (let i = 0; i < RATE_MAX; i++) expect(legacy('192.168.1.30', i)).not.toBeNull();
	expect(legacy('192.168.1.30', RATE_MAX)).toBeNull();
	expect(legacy('192.168.1.31', RATE_MAX)).not.toBeNull();
	const seen = new Map<string, number>();
	expect(answer(ask(), from('192.168.1.40'), new SourceLimiter(), 0, seen)).not.toBeNull();
	expect(answer(ask(), from('192.168.1.41'), new SourceLimiter(), 500, seen)).toBeNull();
	expect(answer(ask(), from('192.168.1.42'), new SourceLimiter(), 1000, seen)).not.toBeNull();
});

test('a conflict is another host holding one of our names with other data; our own echo and other names are not', () => {
	const response = (answers: MdnsPacket['answers']): MdnsPacket => ({ type: 'response', answers });
	expect(conflicts(response([{ name: 'Encore.local', type: 'A', data: '192.168.1.99' }]), claim, [LINK])).toBe(true);
	const srv = { priority: 0, weight: 0, port: 8080, target: 'other.local' };
	expect(conflicts(response([{ name: 'encore._http._tcp.local', type: 'SRV', data: srv }]), claim, [LINK])).toBe(true);
	// Our own announcement looped back, as dns-packet decodes it (field order and TXT buffers differ).
	const echo = response([
		{ name: 'encore.local', type: 'A', data: '192.168.1.20' },
		{
			name: 'encore._http._tcp.local',
			type: 'SRV',
			data: { target: 'encore.local', port: 3000, weight: 0, priority: 0 }
		},
		{ name: 'encore._http._tcp.local', type: 'TXT', data: [Buffer.from('')] }
	]);
	expect(conflicts(echo, claim, [LINK])).toBe(false);
	// While probing we have sent nothing, so even our own data is someone else's: Avahi holding the machine's name.
	const avahi = response([{ name: 'encore.local', type: 'A', data: '192.168.1.20' }]);
	expect(conflicts(avahi, claim, [LINK], true)).toBe(true);
	expect(conflicts(avahi, claim, [LINK], false)).toBe(false);
	// Our own goodbye for an old address, looped back while we probe on the new one, claims nothing (#1823).
	const goodbye = response([{ name: 'encore.local', type: 'A', ttl: 0, data: '192.168.1.19' }]);
	expect(conflicts(goodbye, claim, [LINK], true)).toBe(false);
	// The host's own responder answering for the host's own name is never ours to fight.
	expect(conflicts(response([{ name: 'mybox.local', type: 'A', data: '192.168.1.20' }]), claim, [LINK])).toBe(false);
	expect(
		conflicts({ type: 'query', answers: [{ name: 'encore.local', type: 'A', data: '1.2.3.4' }] }, claim, [LINK])
	).toBe(false);
	// The next name is a fresh claim: what conflicted with `encore` does not with `encore-2`.
	const taken = response([{ name: 'encore.local', type: 'A', data: '192.168.1.99' }]);
	expect(conflicts(taken, claimFor(candidate('encore', 2), 3000), [LINK])).toBe(false);
});

test('two probes at once: the higher address wins, our own probe is a tie, other names are none of our business', () => {
	const theirs = (ip: string) => probePacket(claim, [{ ...LINK, v4: ip }]);
	expect(tiebreak(theirs('192.168.1.9'), claim, [LINK])).toBe(1);
	expect(tiebreak(theirs('192.168.1.200'), claim, [LINK])).toBe(-1);
	expect(tiebreak(probePacket(claim, [LINK]), claim, [LINK])).toBe(0);
	expect(tiebreak(probePacket(claimFor('other', 3000), [LINK]), claim, [LINK])).toBeNull();
	const probe = probePacket(claim, [LINK]);
	expect(probe.questions!.map((q) => q.name)).toEqual(['encore.local', 'encore._http._tcp.local']);
	expect(probe.authorities!.map((r) => r.type).sort()).toEqual(['A', 'SRV', 'TXT']);
});

// A stand-in socket per join, logging what goes out and when it closes. `dead` holds interfaces whose sends fail.
type Event = { at: string; packet?: MdnsPacket; closed?: true };
function stubSockets() {
	const log: Event[] = [];
	const made: (EventEmitter & { at: string })[] = [];
	const dead = new Set<string>();
	const create = (o: { interface: string }) => {
		const at = o.interface;
		const s = Object.assign(new EventEmitter(), {
			at,
			send: (packet: MdnsPacket, _to?: unknown, cb?: (e?: Error | null) => void) => {
				log.push({ at, packet });
				cb?.(dead.has(at) ? new Error('EADDRNOTAVAIL') : null);
			},
			destroy: () => void log.push({ at, closed: true })
		});
		made.push(s);
		queueMicrotask(() => s.emit('ready'));
		return s as unknown as MulticastDns;
	};
	return { log, made, dead, create };
}
const responses = (log: Event[]) => log.filter((e) => e.packet?.type === 'response');
const until = async (ok: () => boolean, ms = 4000) => {
	for (const end = Date.now() + ms; !ok(); await Bun.sleep(20)) if (Date.now() > end) throw new Error('timed out');
};
const goodbyeFor = (ip: string) => (e: Event) =>
	e.packet?.type === 'response' &&
	e.packet.answers!.every((r) => r.ttl === 0) &&
	e.packet.answers!.some((r) => r.type === 'A' && r.data === ip);

/** Every wait in startMdns (probes, announcements, backoff) runs this many times faster here (#4093). */
const FAST = 20;
const wait = (ms: number) => ms / FAST;
/** A real `ms` of startMdns's time, at the stub's speed. */
const pass = (ms: number) => Bun.sleep(wait(ms));

function startStub(net: { ip: string | null; netmask?: string }, stub = stubSockets(), now?: () => number) {
	const eth0 = () => [nic(net.ip!, net.netmask ? { netmask: net.netmask } : {})];
	const interfaces = () => ({ lo: IFACES.lo, ...(net.ip ? { eth0: eth0() } : {}) });
	const opts = { env: {}, hostname: '0.0.0.0', port: 3000, machineName: 'mybox', interfaces, socket: stub.create };
	return startMdns({ ...opts, wait, primary: () => net.ip, ...(now && { now }) });
}

test('a live stop sends one response, every record at TTL 0, before closing; a stop while probing sends none', async () => {
	const stub = stubSockets();
	const live = (await startStub({ ip: '192.168.1.20' }, stub))!;
	await until(() => mdnsHost() === 'encore.local');
	await pass(1100); // past the second announcement
	const mark = stub.log.length;
	await live.stop();
	const after = stub.log.slice(mark);
	expect(responses(after)).toHaveLength(1);
	expect(responses(after)[0]!.packet!.answers!.every((r) => r.ttl === 0)).toBe(true);
	expect(after.map((e) => (e.closed ? 'closed' : e.packet!.type))).toEqual(['response', 'closed']);
	expect(mdnsHost()).toBeNull();

	const early = stubSockets();
	const probing = (await startStub({ ip: '192.168.1.20' }, early))!;
	await probing.stop();
	await pass(1200); // the probe loop's next turn sends nothing either
	expect(responses(early.log)).toHaveLength(0);
	expect(early.log.at(-1)).toEqual({ at: '192.168.1.20', closed: true });
	expect(mdnsHost()).toBeNull();
}, 10_000);

test('a new address says goodbye for the old one, then claims the name again on the new link (#1823)', async () => {
	const net = { ip: '192.168.1.20' as string | null };
	const stub = stubSockets();
	const m = (await startStub(net, stub))!;
	await until(() => mdnsHostFor('192.168.1.20') === 'encore.local');
	await m.recheck(); // unchanged: nothing happens
	expect(stub.made).toHaveLength(1);

	net.ip = '192.168.1.77'; // a new DHCP lease
	let mark = stub.log.length;
	await m.recheck();
	expect(mdnsHostFor('192.168.1.20')).toBeNull();
	expect(stub.log.slice(mark, mark + 2)).toMatchObject([{ at: '192.168.1.20' }, { at: '192.168.1.20', closed: true }]);
	expect(goodbyeFor('192.168.1.20')(stub.log[mark]!)).toBe(true);
	expect(stub.made.at(-1)!.at).toBe('192.168.1.77');
	await until(() => mdnsHostFor('192.168.1.77') === 'encore.local');
	const probes = stub.log.slice(mark).filter((e) => e.packet?.type === 'query');
	expect(probes.flatMap((e) => e.packet!.authorities!).filter((r) => r.type === 'A')[0]!.data).toBe('192.168.1.77');

	// The old address is already gone, so its socket can't send: the goodbye goes out on the new link instead.
	stub.dead.add('192.168.1.77');
	net.ip = '192.168.1.88';
	mark = stub.log.length;
	await m.recheck();
	const moved = stub.log.slice(mark);
	expect(moved.filter(goodbyeFor('192.168.1.77')).map((e) => e.at)).toEqual(['192.168.1.77', '192.168.1.88']);
	await until(() => mdnsHostFor('192.168.1.88') === 'encore.local');
	await m.stop();
}, 15_000);

test('no LAN address left withdraws the name until one comes back; a socket error joins again (#1823)', async () => {
	const net = { ip: '192.168.1.20' as string | null };
	const stub = stubSockets();
	const clock = { now: 1_000_000 };
	const m = (await startStub(net, stub, () => clock.now))!;
	await until(() => mdnsHost() === 'encore.local');
	net.ip = null; // Wi-Fi dropped
	// Between checks the typed address and the allowlist already drop the name; the socket closes at the check.
	expect(mdnsHostFor('192.168.1.20')).toBeNull();
	expect(mdnsHost()).toBeNull();
	const mark = stub.log.length;
	await m.recheck();
	expect(mdnsHost()).toBeNull();
	expect(stub.log.slice(mark).filter(goodbyeFor('192.168.1.20'))).toHaveLength(1);
	expect(stub.log.at(-1)!.closed).toBe(true);
	await m.recheck();
	expect(stub.made).toHaveLength(1);

	net.ip = '192.168.1.20';
	await m.recheck();
	await until(() => mdnsHost() === 'encore.local');
	expect(stub.made).toHaveLength(2);

	const err = Object.assign(new Error('send ENETDOWN'), { code: 'ENETDOWN' });
	stub.made.at(-1)!.emit('warning', err);
	expect(mdnsHost()).toBeNull();
	await until(() => stub.made.length === 3 && mdnsHost() === 'encore.local');
	// A datagram that isn't DNS changes nothing.
	stub.made.at(-1)!.emit('warning', Object.assign(new Error('bad'), { code: 'ERR_OUT_OF_RANGE' }));
	expect(mdnsHost()).toBe('encore.local');
	// A second error in a row waits twice as long.
	const warn = spyOn(console, 'warn');
	stub.made.at(-1)!.emit('warning', err);
	expect(String(warn.mock.calls.at(-1)?.[0])).toContain('joining again in 2 s');
	await until(() => stub.made.length === 4 && mdnsHost() === 'encore.local', 6000);
	// A regular check between repeating errors finds the socket healthy but does not reset the wait (#2197).
	await m.recheck();
	stub.made.at(-1)!.emit('warning', err);
	expect(String(warn.mock.calls.at(-1)?.[0])).toContain('joining again in 4 s');
	await until(() => stub.made.length === 5 && mdnsHost() === 'encore.local', 8000);
	// A whole RECHECK_MS with no error: the next healthy check resets it.
	clock.now += RECHECK_MS;
	await m.recheck();
	stub.made.at(-1)!.emit('warning', err);
	expect(String(warn.mock.calls.at(-1)?.[0])).toContain('joining again in 1 s');
	await m.stop();
}, 25_000);

test('a netmask change on the same address is caught at the next query, not the next check (#2197)', async () => {
	const net = { ip: '192.168.1.20' as string | null, netmask: '255.255.255.0' };
	const stub = stubSockets();
	const m = (await startStub(net, stub))!;
	await until(() => mdnsHostFor('192.168.1.20') === 'encore.local');
	expect(stub.made).toHaveLength(1);
	net.netmask = '255.255.0.0';
	stub.made.at(-1)!.emit('query', ask(), from('192.168.1.30'));
	await until(() => stub.made.length === 2 && mdnsHostFor('192.168.1.20') === 'encore.local');
	await m.stop();
}, 10_000);

test('renumbered on the same interface: no reply carries the old address, and the name moves (#2185)', async () => {
	const net = { ip: '192.168.1.20' as string | null };
	const stub = stubSockets();
	const m = (await startStub(net, stub))!;
	await until(() => mdnsHostFor('192.168.1.20') === 'encore.local');
	await pass(1100); // past the second announcement
	net.ip = '192.168.1.21'; // a new lease on the same NIC, before the next check
	expect(mdnsHost()).toBeNull(); // the allowlist drops it at once
	const mark = stub.log.length;
	stub.made.at(-1)!.emit('query', ask(), from('192.168.1.30'));
	const stale = (e: Event) =>
		e.packet?.type === 'response' &&
		e.packet.answers!.some((r) => r.type === 'A' && r.data === '192.168.1.20' && r.ttl !== 0);
	expect(stub.log.slice(mark).filter(stale)).toHaveLength(0);
	await until(() => mdnsHostFor('192.168.1.21') === 'encore.local');
	expect(stub.log.slice(mark).filter(goodbyeFor('192.168.1.20'))).toHaveLength(1);
	expect(stub.log.slice(mark).filter(stale)).toHaveLength(0);
	await m.stop();
}, 10_000);
