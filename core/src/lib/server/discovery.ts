// LAN discovery for TV clients (#1691): a UDP "who's there?" probe, answered with where Encore's HTTP listener is.
// On by default (ENCORE_DISCOVERY=0 turns it off). Relative imports only: server.ts loads this outside SvelteKit.
// See docs/SERVER.md#lan-discovery for the wire format and the exposure rules.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { isIP } from 'node:net';
import { capText } from '../contract/core/text';

type Env = Record<string, string | undefined>;

/** Not Jellyfin's 7359; unassigned at IANA, and below Linux's ephemeral range (32768-60999). */
export const DISCOVERY_PORT = 7368;
export const PROBE_MAGIC = 'ENCORE_DISCOVER 1';
/** Larger probes are ignored unread: a probe only needs to be as long as the reply it asks for. */
export const MAX_PROBE_BYTES = 512;
/** Per source address: at most RATE_MAX answers in RATE_WINDOW_MS, then silence until the window passes. */
export const RATE_MAX = 5;
export const RATE_WINDOW_MS = 10_000;
/** How many sources the limiter remembers; past it, the oldest is forgotten first. */
const RATE_TRACKED = 1024;
const NAME_MAX = 63;

export interface DiscoveryConfig {
	enabled: boolean;
	port: number;
}

/** On unless ENCORE_DISCOVERY is `0`; a port that isn't 1-65535 falls back to the default. */
export function discoveryConfig(env: Env = process.env): DiscoveryConfig {
	const raw = env.ENCORE_DISCOVERY_PORT?.trim();
	const port = raw && /^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 65535 ? Number(raw) : DISCOVERY_PORT;
	return { enabled: env.ENCORE_DISCOVERY?.trim() !== '0', port };
}

/** ENCORE_SERVER_NAME, else the host name: printable, one line, at most NAME_MAX UTF-16 units of whole characters. */
export function serverName(env: Env = process.env, host: () => string = hostname): string {
	const clean = (s: string) => capText(s.replace(/[\p{Cc}\p{Cf}]/gu, '').trim(), NAME_MAX);
	return clean(env.ENCORE_SERVER_NAME ?? '') || clean(host()) || 'Encore';
}

/** A random id kept in `DATA_DIR/instance-id`, so a TV can tell one Encore from another across restarts. */
export function instanceId(dataDir: string): string {
	const file = join(dataDir, 'instance-id');
	try {
		const kept = readFileSync(file, 'utf8').trim();
		if (/^[0-9a-f-]{36}$/.test(kept)) return kept;
	} catch {
		/* none yet */
	}
	const id = randomUUID();
	try {
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, `${id}\n`);
	} catch {
		/* an unwritable data dir (or an ephemeral run) gets a new id per start */
	}
	return id;
}

/** RFC 1918, carrier-grade NAT, link-local and loopback, in IPv4 or IPv6 (including IPv4-mapped). */
export function isPrivateSource(address: string): boolean {
	let a = address.toLowerCase();
	const zone = a.indexOf('%');
	if (zone >= 0) a = a.slice(0, zone);
	if (a.startsWith('::ffff:') && isIP(a.slice(7)) === 4) a = a.slice(7);
	if (isIP(a) === 4) {
		const [p, q] = a.split('.').map(Number) as [number, number];
		return (
			p === 10 ||
			p === 127 ||
			(p === 172 && q >= 16 && q <= 31) ||
			(p === 192 && q === 168) ||
			(p === 100 && q >= 64 && q <= 127) ||
			(p === 169 && q === 254)
		);
	}
	if (isIP(a) === 6) {
		if (a === '::1') return true;
		const first = parseInt(a.split(':')[0] || '0', 16);
		return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
	}
	return false;
}

/** The probe is the magic, then only padding (spaces, NULs or line ends) up to MAX_PROBE_BYTES. */
export function isProbe(msg: Uint8Array): boolean {
	if (msg.length < PROBE_MAGIC.length || msg.length > MAX_PROBE_BYTES) return false;
	for (let i = 0; i < PROBE_MAGIC.length; i++) if (msg[i] !== PROBE_MAGIC.charCodeAt(i)) return false;
	for (let i = PROBE_MAGIC.length; i < msg.length; i++) {
		const b = msg[i];
		if (b !== 0x20 && b !== 0x00 && b !== 0x0a && b !== 0x0d) return false;
	}
	return true;
}

/** Answers per source address in a sliding window; remembers at most RATE_TRACKED sources. */
export class SourceLimiter {
	#seen = new Map<string, number[]>();
	allow(source: string, now: number): boolean {
		const recent = (this.#seen.get(source) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
		const ok = recent.length < RATE_MAX;
		if (ok) recent.push(now);
		this.#seen.delete(source);
		this.#seen.set(source, recent);
		if (this.#seen.size > RATE_TRACKED) this.#seen.delete(this.#seen.keys().next().value!);
		return ok;
	}
}

export interface DiscoveryInfo {
	id: string;
	name: string;
	port: number;
	version: string;
}

/** The reply, built once: where the HTTP listener is, and nothing secret. It never echoes probe bytes. */
export function replyBytes(info: DiscoveryInfo): Uint8Array {
	return new TextEncoder().encode(
		JSON.stringify({
			service: 'encore',
			v: 1,
			id: info.id,
			name: info.name,
			port: info.port,
			version: info.version,
			tv: '/tv'
		})
	);
}

/**
 * What to send back for one datagram, or null to stay silent: a well-formed probe, from a private source, within
 * that source's rate, and at least as long as the reply, so the reply can never amplify.
 */
export function answer(
	msg: Uint8Array,
	source: string,
	reply: Uint8Array,
	limiter: SourceLimiter,
	now: number
): Uint8Array | null {
	if (!isProbe(msg) || reply.length > msg.length || !isPrivateSource(source)) return null;
	return limiter.allow(source, now) ? reply : null;
}

/** Opens the responder on the HTTP listener's own address, or does nothing when discovery is off. */
export async function startDiscovery(opts: {
	env?: Env;
	hostname: string;
	info: DiscoveryInfo;
	now?: () => number;
	/** A test's override: 0 picks any free port. */
	port?: number;
}): Promise<{ port: number; stop: () => void } | null> {
	const config = discoveryConfig(opts.env);
	if (!config.enabled) return null;
	const reply = replyBytes(opts.info);
	const limiter = new SourceLimiter();
	const now = opts.now ?? Date.now;
	const port = opts.port ?? config.port;
	try {
		const socket = await Bun.udpSocket({
			hostname: opts.hostname,
			port,
			socket: {
				data(sock, data, sourcePort, address) {
					const out = answer(data, address, reply, limiter, now());
					if (out) sock.send(out, sourcePort, address);
				}
			}
		});
		return { port: socket.port, stop: () => socket.close() };
	} catch (e) {
		console.warn(`[discovery] off: could not open UDP ${opts.hostname}:${port} (${(e as Error).message})`);
		return null;
	}
}
