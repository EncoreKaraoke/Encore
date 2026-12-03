// mDNS for the LAN (#1781): this box answers to `<name>.local` and offers one `_http._tcp` service, beside LAN
// discovery (#1761). On by default; ENCORE_MDNS=0 turns it off before any socket opens. Relative imports only:
// server.ts loads this outside SvelteKit. See docs/SERVER.md#mdns for the name rules and the exposure rules.
import multicastDns, { type MdnsPacket, type MdnsRecord, type MulticastDns, type RemoteInfo } from 'multicast-dns';
import { isIP } from 'node:net';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import { SourceLimiter, isPrivateSource } from './discovery';

type Env = Record<string, string | undefined>;
type Interfaces = Record<string, NetworkInterfaceInfo[] | undefined>;

export const MDNS_PORT = 5353;
const LABEL_MAX = 63;
/** RFC 6762 §10's host-record TTL; §6.7 caps the TTL in a reply to a one-shot query at 10 s. */
const TTL = 120;
const LEGACY_TTL = 10;
/** §8.1: three probes 250 ms apart. §8.2: a lost tie waits 1 s. §8.3: two announcements 1 s apart. */
const PROBE_MS = 250;
const WAIT_MS = 1000;
/** Past `encore-20`, give up and stay off rather than probe forever. */
export const MAX_TRIES = 20;
/** §6: one record set is multicast at most once a second. */
const MULTICAST_GAP_MS = 1000;
const AUTHORITATIVE = 1 << 10;
/** dns-packet 5 leaves the unicast-response bit in a question's class. */
const QU_CLASS = 'UNKNOWN_32769';
const SERVICE = '_http._tcp.local';
const SERVICES = '_services._dns-sd._udp.local';

/** On unless ENCORE_MDNS is `0`. */
export function mdnsConfig(env: Env = process.env): { enabled: boolean } {
	return { enabled: env.ENCORE_MDNS?.trim() !== '0' };
}

/** ENCORE_SERVER_NAME as one DNS label: lowercase `a-z0-9-`, accents dropped, at most 63 characters; else `encore`. */
export function mdnsLabel(env: Env = process.env): string {
	const label = (env.ENCORE_SERVER_NAME ?? '')
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, LABEL_MAX)
		.replace(/^-+|-+$/g, '');
	return label || 'encore';
}

/** The n-th name to try: the label, then `label-2`, `label-3`, ..., cut so it stays one 63-character label. */
export function candidate(label: string, n: number): string {
	if (n <= 1) return label;
	const suffix = `-${n}`;
	return `${label.slice(0, LABEL_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
}

/** One interface this box is reached on: its private IPv4 address and netmask, and the IPv6 addresses to advertise. */
export interface Link {
	v4: string;
	netmask: string;
	v6: string[];
}

/**
 * Where the HTTP listener can be reached by name. `HOST` 0.0.0.0 (the default): each interface's private IPv4
 * address. `HOST=::` adds the interface's private and link-local IPv6, because only then does HTTP answer on IPv6.
 * Any other `HOST`: only that IPv4 address, if it is a private one here. Loopback and public addresses never.
 */
export function mdnsLinks(host: string, interfaces: Interfaces): Link[] {
	const h = host.trim().toLowerCase();
	const all = h === '' || h === '0.0.0.0' || h === '::';
	if (!all && isIP(h) !== 4) return [];
	const links: Link[] = [];
	for (const list of Object.values(interfaces)) {
		const ext = (list ?? []).filter((a) => !a.internal);
		const v4 = ext.find((a) => a.family === 'IPv4' && isPrivateSource(a.address) && (all || a.address === h));
		if (!v4) continue;
		const v6 = h === '::' ? ext.filter((a) => a.family === 'IPv6' && isPrivateSource(a.address)) : [];
		links.push({ v4: v4.address, netmask: v4.netmask, v6: v6.map((a) => a.address.toLowerCase()) });
	}
	return links;
}

const v4int = (ip: string) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);

/** The link a source is on, or null: only private IPv4 hosts on one of this box's own subnets get a reply (§11). */
export function linkOf(source: string, links: Link[]): Link | null {
	const s = source.toLowerCase().replace(/^::ffff:/, '');
	if (isIP(s) !== 4 || !isPrivateSource(s)) return null;
	return links.find((l) => ((v4int(s) ^ v4int(l.v4)) & v4int(l.netmask)) === 0) ?? null;
}

/** The names this box claims: `<label>.local`, and the service instance `<label>._http._tcp.local`. */
export interface Claim {
	host: string;
	instance: string;
	port: number;
}

export const claimFor = (label: string, port: number): Claim => ({
	host: `${label}.local`,
	instance: `${label}.${SERVICE}`,
	port
});

/** Everything advertised for one link: its addresses, and the service's port. Nothing else goes out. */
export function records(claim: Claim, link: Link, ttl = TTL): MdnsRecord[] {
	return [
		{ name: claim.host, type: 'A', ttl, flush: true, data: link.v4 },
		...link.v6.map((data) => ({ name: claim.host, type: 'AAAA', ttl, flush: true, data })),
		{ name: SERVICES, type: 'PTR', ttl, data: SERVICE },
		{ name: SERVICE, type: 'PTR', ttl, data: claim.instance },
		{
			name: claim.instance,
			type: 'SRV',
			ttl,
			flush: true,
			data: { priority: 0, weight: 0, port: claim.port, target: claim.host }
		},
		{ name: claim.instance, type: 'TXT', ttl, flush: true, data: [''] }
	];
}

/** A record's identity, from either side of dns-packet: names case-blind, SRV by port and target, TXT as text. */
function recordKey(r: MdnsRecord): string {
	const d = r.data as { port?: number; target?: string } | unknown[] | string | undefined;
	const data =
		r.type === 'SRV'
			? `${(d as { port?: number }).port} ${String((d as { target?: string }).target).toLowerCase()}`
			: r.type === 'TXT' && Array.isArray(d)
				? d.map(String).join('\n')
				: String(d).toLowerCase();
	return `${r.name.toLowerCase()} ${r.type} ${data}`;
}

export interface Reply {
	packet: MdnsPacket;
	/** Null: multicast to the group. */
	to: RemoteInfo | null;
}

/**
 * The reply to one query, or null for silence. Only questions about our own names are answered, only for an on-link
 * private source within its rate limit (discovery's: 5 per 10 s), and a multicast record set at most once a second.
 * A one-shot query (any source port but 5353, as `dig` sends) gets a unicast reply with its id and a 10 s TTL (§6.7).
 */
export function reply(
	query: MdnsPacket,
	from: RemoteInfo,
	claim: Claim,
	links: Link[],
	limiter: SourceLimiter,
	now: number,
	lastMulticast: Map<string, number>
): Reply | null {
	const questions = query.questions ?? [];
	if (query.type !== 'query' || !questions.length) return null;
	const link = linkOf(from.address, links);
	if (!link) return null;
	const legacy = from.port !== MDNS_PORT;
	const own = records(claim, link, legacy ? LEGACY_TTL : TTL);
	const asked = (r: MdnsRecord) =>
		questions.some((q) => q.name.toLowerCase() === r.name && (q.type === 'ANY' || q.type === r.type));
	const answers = own.filter(asked);
	if (!answers.length || !limiter.allow(from.address, now)) return null;
	// A service answer brings the records a browser needs next (RFC 6763 §12).
	const service = answers.some((r) => r.name === SERVICE || r.name === claim.instance);
	const additionals = service
		? own.filter((r) => !asked(r) && (r.name === claim.instance || r.name === claim.host))
		: [];
	if (legacy) {
		const unflushed = (r: MdnsRecord) => ({ ...r, flush: false });
		const packet = {
			type: 'response' as const,
			id: query.id,
			flags: AUTHORITATIVE,
			questions,
			answers: answers.map(unflushed),
			additionals: additionals.map(unflushed)
		};
		return { packet, to: from };
	}
	const packet = { type: 'response' as const, flags: AUTHORITATIVE, answers, additionals };
	if (questions.every((q) => q.class === QU_CLASS)) return { packet, to: from };
	const key = `${link.v4} ${answers.map(recordKey).sort().join()}`;
	if (now - (lastMulticast.get(key) ?? -Infinity) < MULTICAST_GAP_MS) return null;
	lastMulticast.set(key, now);
	return { packet, to: null };
}

/** Whether a response from elsewhere gives one of our names a record we don't hold: a conflict (§9). */
export function conflicts(packet: MdnsPacket, claim: Claim, links: Link[]): boolean {
	if (packet.type !== 'response') return false;
	const mine = new Set(links.flatMap((l) => records(claim, l)).map(recordKey));
	const ours = (r: MdnsRecord) => [claim.host, claim.instance].includes(r.name.toLowerCase());
	return [...(packet.answers ?? []), ...(packet.additionals ?? [])].some(
		(r) => ours(r) && ['A', 'AAAA', 'SRV', 'TXT'].includes(r.type) && !mine.has(recordKey(r))
	);
}

const bytesOf = (ip: string) => ip.split('.').map(Number);

/**
 * Another host's probe for our host name while we probe (§8.2): 1 if ours wins, -1 if theirs does, 0 if it is our own
 * probe come back, null if it is not about our name. shortcut: compares the A records only, which is all two Encores
 * differ in; a full §8.2 compare matters only against another responder probing the same name with other types.
 */
export function tiebreak(probe: MdnsPacket, claim: Claim, links: Link[]): -1 | 0 | 1 | null {
	if (probe.type !== 'query') return null;
	const theirs = (probe.authorities ?? [])
		.filter((r) => r.name.toLowerCase() === claim.host && r.type === 'A')
		.map((r) => String(r.data));
	if (!theirs.length) return null;
	const cmp = (a: number[], b: number[]) => a.reduce((c, x, i) => c || x - b[i]!, 0);
	const sorted = (ips: string[]) => ips.map(bytesOf).sort(cmp).flat();
	const [a, b] = [sorted(links.map((l) => l.v4)), sorted(theirs)];
	for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! > b[i]! ? 1 : -1;
	return Math.sign(a.length - b.length) as -1 | 0 | 1;
}

/** "Is anyone using these names?", carrying the records we would claim (§8.1). */
export function probePacket(claim: Claim, links: Link[]): MdnsPacket {
	const claimed = links
		.flatMap((l) => records(claim, l))
		.filter((r) => r.name === claim.host || r.name === claim.instance);
	return {
		type: 'query',
		questions: [
			{ name: claim.host, type: 'ANY' },
			{ name: claim.instance, type: 'ANY' }
		],
		authorities: [...new Map(claimed.map((r) => [recordKey(r), r])).values()]
	};
}

// SvelteKit's bundle is a separate module graph from server.ts's, so the claimed name lives on globalThis, as getApp does.
const LIVE = Symbol.for('encore.mdns');
type Live = { host: string; addresses: () => string[] };
type WithLive = typeof globalThis & { [LIVE]?: Live | null };

/** `<name>.local` once this box has claimed it on the LAN, else null. */
export function mdnsHost(): string | null {
	return (globalThis as WithLive)[LIVE]?.host ?? null;
}

/** The claimed name, only when it resolves to `ip`: under a Docker bridge it resolves to the container's address. */
export function mdnsHostFor(ip: string): string | null {
	const live = (globalThis as WithLive)[LIVE];
	return live?.addresses().includes(ip) ? live.host : null;
}

const setLive = (live: Live | null) => void ((globalThis as WithLive)[LIVE] = live);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Joins the mDNS group beside any system responder (Avahi, Bonjour: the port is shared, and only our own names are
 * answered), claims a name in the background, and answers for it. Null when off, when `HOST` leaves nothing to
 * advertise, or when the socket can't open. Any later socket error turns it off and withdraws the name.
 */
export async function startMdns(opts: {
	env?: Env;
	hostname: string;
	port: number;
	interfaces?: () => Interfaces;
	/** A test's override of 5353. */
	mdnsPort?: number;
}): Promise<{ stop: () => void } | null> {
	if (!mdnsConfig(opts.env).enabled) return null;
	const ifaces = opts.interfaces ?? networkInterfaces;
	const links = () => mdnsLinks(opts.hostname, ifaces());
	if (!links().length) {
		console.warn(`[mdns] off: HOST=${opts.hostname} leaves no private address to advertise`);
		return null;
	}
	const one = !['', '0.0.0.0', '::'].includes(opts.hostname.trim()) ? opts.hostname.trim() : undefined;
	let sock: MulticastDns | undefined;
	try {
		// shortcut: probes and announcements leave by the default multicast interface only (or HOST's); a box on two
		// LANs answers queries on both but announces on one.
		const s = multicastDns({ port: opts.mdnsPort ?? MDNS_PORT, bind: '0.0.0.0', interface: one, reuseAddr: true });
		sock = s;
		await new Promise<void>((resolve, reject) => {
			s.once('ready', resolve);
			s.once('error', reject);
		});
	} catch (e) {
		console.warn(`[mdns] off: could not join the mDNS group (${(e as Error).message})`);
		try {
			sock?.destroy();
		} catch {
			/* never opened */
		}
		return null;
	}
	const socket = sock!;
	const label = mdnsLabel(opts.env);
	const limiter = new SourceLimiter();
	const lastMulticast = new Map<string, number>();
	let n = 1;
	let claim = claimFor(candidate(label, n), opts.port);
	let phase: 'probing' | 'live' | 'off' = 'probing';
	let conflict = false;
	let lost = false;

	const stop = () => {
		if (phase === 'off') return;
		phase = 'off';
		setLive(null);
		socket.destroy();
	};
	// Fail closed: a socket error, or a handler that throws, turns mDNS off instead of taking core down.
	const fail = (e: unknown) => {
		console.warn(`[mdns] off: ${(e as Error).message}`);
		stop();
	};
	const guard =
		<A extends unknown[]>(fn: (...a: A) => void) =>
		(...a: A) => {
			try {
				fn(...a);
			} catch (e) {
				fail(e);
			}
		};
	socket.on('error', fail);
	socket.on('warning', () => {
		/* a datagram that isn't DNS: ignored */
	});
	socket.on(
		'query',
		guard((q: MdnsPacket, from: RemoteInfo) => {
			const here = links();
			if (!linkOf(from.address, here)) return;
			if (phase === 'probing') {
				if (tiebreak(q, claim, here) === -1) lost = true;
				return;
			}
			if (phase !== 'live') return;
			const out = reply(q, from, claim, here, limiter, Date.now(), lastMulticast);
			if (out) socket.send(out.packet, out.to ?? undefined);
		})
	);
	socket.on(
		'response',
		guard((p: MdnsPacket, from: RemoteInfo) => {
			const here = links();
			if (phase === 'off' || !linkOf(from.address, here) || !conflicts(p, claim, here)) return;
			if (phase === 'probing') conflict = true;
			else void claimName(); // §9: a conflict after announcing starts probing again
		})
	);

	const claimName = async () => {
		phase = 'probing';
		setLive(null);
		while (n <= MAX_TRIES) {
			claim = claimFor(candidate(label, n), opts.port);
			conflict = lost = false;
			await sleep(Math.random() * PROBE_MS);
			for (let i = 0; i < 3 && !conflict && !lost && phase === 'probing'; i++) {
				socket.send(probePacket(claim, links()));
				await sleep(PROBE_MS);
			}
			if (phase !== 'probing') return;
			if (conflict) {
				n++;
				continue;
			}
			if (lost) {
				await sleep(WAIT_MS);
				continue;
			}
			phase = 'live';
			const announce = () => {
				const answers = links().flatMap((l) => records(claim, l));
				socket.send({
					type: 'response',
					flags: AUTHORITATIVE,
					answers: [...new Map(answers.map((r) => [recordKey(r), r])).values()]
				});
			};
			announce();
			setLive({ host: claim.host, addresses: () => links().map((l) => l.v4) });
			console.log(`[core] mDNS: http://${claim.host}:${opts.port} (ENCORE_MDNS=0 turns it off)`);
			await sleep(WAIT_MS);
			if (phase === 'live') announce();
			return;
		}
		console.warn(`[mdns] off: ${candidate(label, 1)}.local to ${candidate(label, MAX_TRIES)}.local are all taken here`);
		stop();
	};
	void claimName().catch(fail);
	return { stop };
}
