// mDNS for the LAN (#1781): this box answers to `<name>.local` and offers one `_http._tcp` service, beside LAN
// discovery (#1761). On by default; ENCORE_MDNS=0 turns it off before any socket opens. Relative imports only:
// server.ts loads this outside SvelteKit. See docs/SERVER.md#mdns for the name rules and the exposure rules.
import multicastDns, { type MdnsPacket, type MdnsRecord, type MulticastDns, type RemoteInfo } from 'multicast-dns';
import { isIP } from 'node:net';
import { hostname, networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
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
 * The one link the name is advertised on (RFC 6762 §15): the interface holding `primary`, the LAN address the TV
 * shows (`HOST` itself when it is one address). `HOST=::` adds that interface's private and link-local IPv6, since
 * only then does HTTP answer on IPv6. Empty for a loopback, public or IPv6 `HOST`, or no private `primary`.
 */
export function mdnsLinks(host: string, primary: string | null, interfaces: Interfaces): Link[] {
	const h = host.trim().toLowerCase();
	const all = h === '' || h === '0.0.0.0' || h === '::';
	if (!primary || !isPrivateSource(primary) || isIP(primary) !== 4 || (!all && primary !== h)) return [];
	for (const list of Object.values(interfaces)) {
		const ext = (list ?? []).filter((a) => !a.internal);
		const v4 = ext.find((a) => a.family === 'IPv4' && a.address === primary);
		if (!v4) continue;
		const v6 = h === '::' ? ext.filter((a) => a.family === 'IPv6' && isPrivateSource(a.address)) : [];
		return [{ v4: v4.address, netmask: v4.netmask, v6: v6.map((a) => a.address.toLowerCase()) }];
	}
	return [];
}

/** The machine's own host name, as its system responder claims it (`box` for `box.lan`). Encore never takes it. */
export const ownLabel = (name = hostname()) => name.split('.')[0]!.toLowerCase();

/** The n-th name to try, from `n` on, skipping the machine's own host name. */
export function nextFree(label: string, n: number, own: string): number {
	while (candidate(label, n) === own) n++;
	return n;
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

/**
 * Whether a response is a conflict (§9). While probing, any answer for our names is someone else's, even with our
 * data: we have sent none yet, and a system responder that holds the machine's name answers with our address. Once
 * live, only data we don't hold is, because our own answers come back to us. A goodbye (TTL 0) claims nothing: ours
 * for an old address comes back while we probe on the new one.
 */
export function conflicts(packet: MdnsPacket, claim: Claim, links: Link[], probing = false): boolean {
	if (packet.type !== 'response') return false;
	const mine = new Set(links.flatMap((l) => records(claim, l)).map(recordKey));
	const ours = (r: MdnsRecord) => [claim.host, claim.instance].includes(r.name.toLowerCase());
	return [...(packet.answers ?? []), ...(packet.additionals ?? [])].some(
		(r) =>
			ours(r) && r.ttl !== 0 && ['A', 'AAAA', 'SRV', 'TXT'].includes(r.type) && (probing || !mine.has(recordKey(r)))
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

/** `<name>.local` once this box has claimed it on the LAN and still holds its address, else null. */
export function mdnsHost(): string | null {
	const live = (globalThis as WithLive)[LIVE];
	return live?.addresses().length ? live.host : null;
}

/** The claimed name, only when it resolves to `ip`: under a Docker bridge it resolves to the container's address. */
export function mdnsHostFor(ip: string): string | null {
	const live = (globalThis as WithLive)[LIVE];
	return live?.addresses().includes(ip) ? live.host : null;
}

/** An errno from the socket, such as `ENETDOWN`; not a parse error (`ERR_OUT_OF_RANGE`, or no code). */
export const isSocketError = (e: { code?: unknown }) => typeof e.code === 'string' && /^E[A-Z]+$/.test(e.code);

const setLive = (live: Live | null) => void ((globalThis as WithLive)[LIVE] = live);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How often the LAN address is read again (#1823): a new DHCP lease or a dropped Wi-Fi shows within this. */
export const RECHECK_MS = 30_000;
type SocketOptions = { port: number; bind: string; interface: string; reuseAddr: boolean };
const sameLink = (a: Link | null, b: Link | null) =>
	!!a && !!b && a.v4 === b.v4 && a.netmask === b.netmask && a.v6.join() === b.v6.join();

/**
 * Joins the mDNS group on the primary link beside any system responder (Avahi, Bonjour: the port is shared, and only
 * our own names are answered), claims a name in the background, and answers for it. Null when off, when nothing
 * private is left to advertise, or when the socket can't open. The link is read again every RECHECK_MS and after a
 * socket error: a new address says goodbye for the old one and claims the name again on the new link, and no address
 * at all withdraws the name until one comes back.
 */
export async function startMdns(opts: {
	env?: Env;
	hostname: string;
	port: number;
	/** The LAN address the TV shows, read at each check: the default route's interface, or `HOST`. */
	primary: () => string | null;
	interfaces?: () => Interfaces;
	/** A test's override of 5353. */
	mdnsPort?: number;
	/** A test's override of the machine's host name. */
	machineName?: string;
	/** A test's stand-in for the socket. */
	socket?: (o: SocketOptions) => MulticastDns;
	/** A test's clock for the error backoff. */
	now?: () => number;
	/** A test's speed-up: how long each wait (a probe, an announcement, a backoff, in ms) really takes. */
	wait?: (ms: number) => number;
}): Promise<{ stop: () => Promise<void>; recheck: () => Promise<void> } | null> {
	if (!mdnsConfig(opts.env).enabled) return null;
	const now = opts.now ?? Date.now;
	const real = opts.wait ?? ((ms: number) => ms);
	const pause = (ms: number) => sleep(real(ms));
	const ifaces = opts.interfaces ?? networkInterfaces;
	const read = (): Link | null => mdnsLinks(opts.hostname, opts.primary(), ifaces())[0] ?? null;
	const first = read();
	if (!first) {
		console.warn(`[mdns] off: HOST=${opts.hostname} leaves no private LAN address to advertise`);
		return null;
	}
	const create = opts.socket ?? multicastDns;
	const label = mdnsLabel(opts.env);
	const limiter = new SourceLimiter();
	const lastMulticast = new Map<string, number>();
	const own = ownLabel(opts.machineName);
	let n = 1;
	let claim = claimFor(candidate(label, n), opts.port);
	// shortcut: the group is joined on the primary link only, so a box on two LANs is named on one; join per link
	// when someone runs Encore across two LANs.
	let link: Link | null = first;
	let socket: MulticastDns | null = null;
	let phase: 'probing' | 'live' | 'off' = 'off';
	let conflict = false;
	let lost = false;
	let stopped = false;
	// The first check is a whole RECHECK_MS away, well after the first join below has settled.
	const timer = setInterval(() => void recheck(), RECHECK_MS);
	timer.unref?.();
	const links = () => (link ? [link] : []);

	/** Resolves whether the packet went out; a dead socket that never calls back counts as not. */
	const say = (s: MulticastDns, packet: MdnsPacket) =>
		Promise.race([
			new Promise<boolean>((done) => s.send(packet, undefined, (e?: Error | null) => done(!e))),
			pause(WAIT_MS).then(() => false)
		]);
	const announcement = (l: Link, ttl?: number): MdnsPacket => ({
		type: 'response',
		flags: AUTHORITATIVE,
		answers: records(claim, l, ttl)
	});

	/** Closes the socket. A live name says goodbye (TTL 0, §10.1) so LAN caches drop it at once instead of after 120 s;
	 *  a goodbye that could not go out is returned, to send on the next link. */
	const leave = async (): Promise<MdnsPacket | null> => {
		const s = socket;
		if (!s) return null;
		const goodbye = phase === 'live' && link ? announcement(link, 0) : null;
		socket = null;
		phase = 'off';
		setLive(null);
		const sent = goodbye ? await say(s, goodbye) : true;
		try {
			s.destroy();
		} catch {
			/* already closed */
		}
		return sent ? null : goodbye;
	};
	const stop = async () => {
		stopped = true;
		clearInterval(timer);
		await checking;
		await leave();
	};
	// Fail closed: a handler that throws turns mDNS off for good instead of taking core down.
	const fail = (e: unknown) => {
		console.warn(`[mdns] off: ${(e as Error).message}`);
		void stop();
	};
	// A socket error (`ENETDOWN`, a failed group join) closes the socket and joins again after 1 s, doubling per repeat
	// up to RECHECK_MS; a check that finds the socket healthy a whole RECHECK_MS after the last error resets it, so a
	// regular check between repeating errors does not.
	let errors = 0;
	let lastError = -Infinity;
	const broken = (s: MulticastDns) => (e: Error) => {
		if (socket !== s) return;
		lastError = now();
		const wait = Math.min(WAIT_MS * 2 ** errors++, RECHECK_MS);
		console.warn(`[mdns] socket error (${e.message}): joining again in ${wait / 1000} s`);
		void leave().then(() => setTimeout(() => void recheck(), real(wait)).unref?.());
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

	const join = async (l: Link): Promise<boolean> => {
		let s: MulticastDns | undefined;
		try {
			s = create({ port: opts.mdnsPort ?? MDNS_PORT, bind: '0.0.0.0', interface: l.v4, reuseAddr: true });
			const opened = s;
			await new Promise<void>((resolve, reject) => {
				opened.once('ready', resolve);
				opened.once('error', reject);
			});
		} catch (e) {
			console.warn(`[mdns] off: could not join the mDNS group (${(e as Error).message})`);
			try {
				s?.destroy();
			} catch {
				/* never opened */
			}
			return false;
		}
		if (stopped) {
			s.destroy();
			return false;
		}
		const me = s;
		socket = me;
		link = l;
		me.on('error', broken(me));
		// multicast-dns reports a datagram that isn't DNS, and any socket error but a bind one, as a warning. Only an
		// errno means the socket stopped working.
		me.on('warning', (e: NodeJS.ErrnoException) => {
			if (isSocketError(e)) broken(me)(e);
		});
		me.on(
			'query',
			guard((q: MdnsPacket, from: RemoteInfo) => {
				const here = links();
				if (socket !== me || !linkOf(from.address, here)) return;
				// Renumbered on the same interface (address, netmask or IPv6): never answer with the old link while the check
				// catches up.
				if (!sameLink(read(), link)) return void recheck();
				if (phase === 'probing') {
					if (tiebreak(q, claim, here) === -1) lost = true;
					return;
				}
				if (phase !== 'live') return;
				const out = reply(q, from, claim, here, limiter, Date.now(), lastMulticast);
				if (out) me.send(out.packet, out.to ?? undefined);
			})
		);
		me.on(
			'response',
			guard((p: MdnsPacket, from: RemoteInfo) => {
				const here = links();
				if (socket !== me || phase === 'off' || !linkOf(from.address, here)) return;
				if (!conflicts(p, claim, here, phase === 'probing')) return;
				if (phase === 'probing') conflict = true;
				else void claimName(me).catch(fail); // §9: a conflict after announcing starts probing again
			})
		);
		n = nextFree(label, 1, own);
		void claimName(me).catch(fail);
		return true;
	};

	const claimName = async (s: MulticastDns) => {
		const mine = () => socket === s;
		phase = 'probing';
		setLive(null);
		while (n <= MAX_TRIES) {
			claim = claimFor(candidate(label, n), opts.port);
			conflict = lost = false;
			await pause(Math.random() * PROBE_MS);
			for (let i = 0; i < 3 && !conflict && !lost && mine() && phase === 'probing'; i++) {
				s.send(probePacket(claim, links()));
				await pause(PROBE_MS);
			}
			if (!mine() || phase !== 'probing') return;
			if (conflict) {
				n = nextFree(label, n + 1, own);
				continue;
			}
			if (lost) {
				await pause(WAIT_MS);
				continue;
			}
			phase = 'live';
			void say(s, announcement(link!));
			// The name is typed only while it still resolves to an address this box holds, between checks too.
			setLive({ host: claim.host, addresses: () => (link && read()?.v4 === link.v4 ? [link.v4] : []) });
			console.log(`[core] mDNS: http://${claim.host}:${opts.port} (ENCORE_MDNS=0 turns it off)`);
			await pause(WAIT_MS);
			if (mine() && phase === 'live') void say(s, announcement(link!));
			return;
		}
		console.warn(`[mdns] off: ${candidate(label, 1)}.local to ${candidate(label, MAX_TRIES)}.local are all taken here`);
		await stop();
	};

	/** Reads the link again: unchanged and open is nothing to do; else leave the old one and join the new one, if any. */
	let checking: Promise<void> | null = null;
	const recheck = (): Promise<void> =>
		(checking ??= (async () => {
			const next = read();
			if (stopped) return;
			if (socket && sameLink(next, link)) {
				if (now() - lastError >= RECHECK_MS) errors = 0;
				return;
			}
			const had = link;
			const goodbye = await leave();
			if (!next) {
				link = null;
				if (had) console.warn('[mdns] off: no private LAN address left; the name is withdrawn until one comes back');
				return;
			}
			if (!stopped && (await join(next)) && goodbye && socket) await say(socket, goodbye);
		})().finally(() => (checking = null)));

	if (!(await join(first))) {
		clearInterval(timer);
		return null;
	}
	return { stop, recheck };
}
