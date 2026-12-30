// What every provider gets from the host (#6103): one request path that only reaches the provider's own hosts, its
// own rate limit and month budget, backoff on refusal, and a cache that keeps nothing past the provider's terms.
// See docs/SERVER.md#outside-lists.
import type { JsonFile } from './files';
import { ProviderError, type ProviderCtx, type ProviderInfo } from './types';

const TIMEOUT_MS = 8_000;
/** A reply larger than this is not a list; refused rather than parsed. */
const MAX_REPLY_BYTES = 2_000_000;
/** Below a provider's published rate, so a burst from two lists never touches the line. */
const HEADROOM = 0.8;
/** With no published rate: one call a second. */
const DEFAULT_PER_SECOND = 1;
/** Past this share of a month budget, the provider answers from the cache only. */
const BUDGET_SHARE = 0.9;
const BACKOFF_MAX_SEC = 60;

export interface HostDeps {
	/** Only the call shape the host makes: a URL and its options. */
	fetch: (url: URL, init: RequestInit) => Promise<Response>;
	now: () => number;
	env: Record<string, string | undefined>;
	sleep: (ms: number) => Promise<void>;
}

/** One provider's limiter: the next free slot, a backoff, and this month's count. */
interface Limits {
	nextAt: number;
	backoffUntil: number;
	backoffSec: number;
	month: string;
	used: number;
	health?: string;
}

const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);

/** Seconds until the next UTC month, when a spent month budget opens again. */
function untilNextMonth(ms: number): number {
	const d = new Date(ms);
	return Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - ms) / 1000);
}

/** Each provider's month count as the budget file holds it. */
type Counts = Record<string, { month: string; used: number }>;

function countsIn(doc: unknown): Counts {
	const out: Counts = {};
	if (!doc || typeof doc !== 'object') return out;
	for (const [id, c] of Object.entries(doc)) {
		const { month, used } = (c ?? {}) as Record<string, unknown>;
		if (typeof month === 'string' && Number.isInteger(used) && (used as number) >= 0)
			out[id] = { month, used: used as number };
	}
	return out;
}

/** The host's side of every provider, kept per app. */
export class ProviderHost {
	#limits = new Map<string, Limits>();
	#deps: HostDeps;
	#budget?: JsonFile;
	#saved: Counts;

	/** `budget` keeps the month counts across restarts (the service's); without it they are in memory only. */
	constructor(deps: HostDeps, budget?: JsonFile) {
		this.#deps = deps;
		this.#budget = budget;
		this.#saved = countsIn(budget?.read());
	}

	#of(id: string): Limits {
		let l = this.#limits.get(id);
		if (!l) {
			const saved = this.#saved[id] ?? { month: '', used: 0 };
			this.#limits.set(id, (l = { nextAt: 0, backoffUntil: 0, backoffSec: 0, ...saved }));
		}
		return l;
	}

	#count(id: string, l: Limits): void {
		l.used++;
		if (!this.#budget) return;
		this.#saved[id] = { month: l.month, used: l.used };
		this.#budget.write(this.#saved);
	}

	/** The last refusal or failure, until the next answer. */
	health(id: string): string | undefined {
		return this.#limits.get(id)?.health;
	}

	keySet(info: ProviderInfo): boolean {
		return info.auth.env.some((name) => !!this.#deps.env[name]?.trim());
	}

	ctx(info: ProviderInfo): ProviderCtx {
		return {
			key: (name) => (info.auth.env.includes(name) ? this.#deps.env[name]?.trim() || undefined : undefined),
			get: (url, headers) => this.#get(info, url, headers)
		};
	}

	#fail(info: ProviderInfo, l: Limits, err: ProviderError): never {
		this.#note(info, l, err);
		throw err;
	}

	#note(info: ProviderInfo, l: Limits, err: ProviderError): void {
		err.noted = true;
		l.health = err.why;
		if (err.why === 'rate_limited') {
			l.backoffSec = err.retryAfterSec ?? Math.min(BACKOFF_MAX_SEC, Math.max(1, l.backoffSec * 2));
			l.backoffUntil = this.#deps.now() + l.backoffSec * 1000;
		}
		// The provider and the reason only: a URL can carry a key (Last.fm takes it as a query parameter).
		console.warn(`[lists] ${info.id}: ${err.why}`);
	}

	async #get(info: ProviderInfo, raw: string, headers: Record<string, string> = {}): Promise<unknown> {
		const l = this.#of(info.id);
		const url = new URL(raw);
		// Never anywhere but the provider's own hosts: a list id comes from a phone.
		if (url.protocol !== 'https:' || !info.hosts.includes(url.hostname))
			return this.#fail(info, l, new ProviderError('refused'));
		const now = this.#deps.now();
		if (now < l.backoffUntil) {
			// Still backing off: not a new refusal, so it neither logs nor doubles the wait.
			const err = new ProviderError('rate_limited', Math.ceil((l.backoffUntil - now) / 1000));
			err.noted = true;
			throw err;
		}
		const month = monthOf(now);
		if (l.month !== month) Object.assign(l, { month, used: 0 });
		// In process (core) the count is in memory and a restart starts it again; the service keeps it in its file.
		if (info.limits.perMonth && l.used >= info.limits.perMonth * BUDGET_SHARE)
			return this.#fail(info, l, new ProviderError('rate_limited', untilNextMonth(now)));
		const gap = 1000 / ((info.limits.perSecond ?? DEFAULT_PER_SECOND) * HEADROOM);
		const at = Math.max(now, l.nextAt);
		l.nextAt = at + gap;
		if (at > now) await this.#deps.sleep(at - now);
		this.#count(info.id, l);
		let res: Response;
		try {
			res = await this.#deps.fetch(url, {
				headers: { accept: 'application/json', 'user-agent': 'Encore (karaoke; self-hosted)', ...headers },
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch {
			return this.#fail(info, l, new ProviderError('down'));
		}
		if (res.status === 429) {
			const after = Number(res.headers.get('retry-after'));
			return this.#fail(info, l, new ProviderError('rate_limited', after > 0 ? after : undefined));
		}
		if (res.status >= 500) return this.#fail(info, l, new ProviderError('down'));
		if (!res.ok) return this.#fail(info, l, new ProviderError('refused'));
		// A window spent (ListenBrainz's X-RateLimit-* headers): the next call waits for it to reset, not for a 429.
		const resetIn = Number(res.headers.get('x-ratelimit-reset-in'));
		if (res.headers.get('x-ratelimit-remaining') === '0' && resetIn > 0)
			l.nextAt = Math.max(l.nextAt, this.#deps.now() + Math.min(resetIn, BACKOFF_MAX_SEC) * 1000);
		const text = await res.text();
		if (Buffer.byteLength(text, 'utf8') > MAX_REPLY_BYTES) return this.#fail(info, l, new ProviderError('refused'));
		try {
			const body: unknown = JSON.parse(text);
			l.backoffSec = 0;
			l.health = undefined;
			return body;
		} catch {
			// A challenge page or a maintenance page instead of JSON reads as down (seen once from ListenBrainz).
			return this.#fail(info, l, new ProviderError('down'));
		}
	}

	/** An adapter's own refusal from inside a 200 (a provider's error body, Last.fm's 29 among them): counted as the
	 *  host's would be, so it backs off too. One the host threw itself is already counted. */
	record(info: ProviderInfo, err: ProviderError): void {
		if (!err.noted) this.#note(info, this.#of(info.id), err);
	}
}

interface Entry<T> {
	at: number;
	bytes: number;
	value: T;
}

/** How long an entry may be kept: fresh for `listTtlSec`, then served stale for `staleSec` where the terms allow it. */
const keepMs = (info: ProviderInfo) =>
	(info.terms.listTtlSec + (info.terms.persist ? (info.terms.staleSec ?? 0) : 0)) * 1000;

const isEntry = (e: unknown): e is Entry<unknown> => {
	const { at, bytes } = (e ?? {}) as Record<string, unknown>;
	return typeof at === 'number' && typeof bytes === 'number' && 'value' in (e as object);
};

/** Fetched lists, kept per provider for no longer than its terms allow and within its byte cap (UTF-8 bytes, one
 *  budget per provider for everything kept of it). In memory, and with `disk` (the service's file) also on disk, but
 *  only for a provider whose terms say `persist`. */
export class TermsCache<T> {
	#byProvider = new Map<string, Map<string, Entry<T>>>();
	#now: () => number;
	#disk?: JsonFile;
	/** What the file held at start, per provider id, taken up the first time that provider is asked. */
	#loaded: Record<string, unknown>;
	/** The providers asked for whose terms say `persist`: what `#save` writes. */
	#persists = new Set<string>();

	constructor(now: () => number, disk?: JsonFile) {
		this.#now = now;
		this.#disk = disk;
		const doc = disk?.read();
		this.#loaded = doc && typeof doc === 'object' ? { ...(doc as Record<string, unknown>) } : {};
	}

	/** At start: the file keeps only live `persist` providers' entries still within their terms. Anything else (a
	 *  provider removed, or whose terms no longer say `persist`, or an entry past `staleSec`) goes now, not when asked. */
	prune(infos: ProviderInfo[]): void {
		const byId = new Map(infos.map((i) => [i.id, i]));
		const now = this.#now();
		let changed = false;
		for (const [id, saved] of Object.entries(this.#loaded)) {
			const info = byId.get(id);
			const kept =
				info?.terms.persist && Array.isArray(saved)
					? saved.filter(
							(p) => Array.isArray(p) && typeof p[0] === 'string' && isEntry(p[1]) && now - p[1].at < keepMs(info)
						)
					: undefined;
			if (kept && kept.length === (saved as unknown[]).length) continue;
			changed = true;
			if (kept?.length) this.#loaded[id] = kept;
			else delete this.#loaded[id];
		}
		if (changed) this.#save();
	}

	#map(info: ProviderInfo): Map<string, Entry<T>> {
		let m = this.#byProvider.get(info.id);
		if (m) return m;
		this.#byProvider.set(info.id, (m = new Map()));
		const saved = this.#loaded[info.id];
		delete this.#loaded[info.id];
		if (info.terms.persist) this.#persists.add(info.id);
		// A provider whose terms no longer allow disk takes nothing back from it.
		if (info.terms.persist && Array.isArray(saved))
			for (const pair of saved)
				if (Array.isArray(pair) && typeof pair[0] === 'string' && isEntry(pair[1])) m.set(pair[0], pair[1] as Entry<T>);
		return m;
	}

	/** The persist providers' entries, written whole, with what the file held for a provider not asked for yet.
	 *  Nothing of any other provider is ever in it. */
	#save(): void {
		if (!this.#disk) return;
		const doc: Record<string, unknown> = { ...this.#loaded };
		for (const [id, m] of this.#byProvider) if (this.#persists.has(id)) doc[id] = [...m];
		this.#disk.write(doc);
	}

	#entry(info: ProviderInfo, key: string): Entry<T> | undefined {
		const m = this.#map(info);
		const e = m.get(key);
		if (e && this.#now() - e.at >= keepMs(info)) {
			m.delete(key);
			return undefined;
		}
		return e;
	}

	/** A fresh entry, else undefined. */
	get(info: ProviderInfo, key: string): T | undefined {
		const e = this.#entry(info, key);
		return e && this.#now() - e.at < info.terms.listTtlSec * 1000 ? e.value : undefined;
	}

	/** The last good copy past its freshness, where the terms allow serving one stale; else undefined. */
	stale(info: ProviderInfo, key: string): T | undefined {
		return this.#entry(info, key)?.value;
	}

	set(info: ProviderInfo, key: string, value: T): void {
		const m = this.#map(info);
		m.delete(key);
		// Expired entries go on every write, so one a phone never asks for again doesn't stay for the process's life.
		const now = this.#now();
		for (const [k, x] of m) if (now - x.at >= keepMs(info)) m.delete(k);
		const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
		const cap = info.terms.maxCacheBytes;
		if (cap === undefined || bytes <= cap) m.set(key, { at: now, bytes, value });
		if (cap !== undefined) {
			// Oldest first: a Map keeps insertion order, and a set re-inserts.
			let total = [...m.values()].reduce((n, x) => n + x.bytes, 0);
			for (const [k, x] of m) {
				if (total <= cap) break;
				m.delete(k);
				total -= x.bytes;
			}
		}
		if (info.terms.persist) this.#save();
	}

	/** Everything kept for one provider, in bytes: what the cap is held to. */
	bytesOf(id: string): number {
		return [...(this.#byProvider.get(id)?.values() ?? [])].reduce((n, x) => n + x.bytes, 0);
	}

	/** A provider turned off keeps nothing, on disk included. */
	drop(id: string): void {
		this.#byProvider.delete(id);
		const kept = id in this.#loaded || this.#persists.has(id);
		delete this.#loaded[id];
		this.#persists.delete(id);
		if (kept) this.#save();
	}
}
