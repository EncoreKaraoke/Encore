// G-06 Search's queries (D-36, ruling R15): one endpoint, two parts. The library part answers every query and never
// waits for the online one; the online part runs from 3 characters, online only. A newer query aborts the older one, so
// only the latest renders. Offline the library part shows the last answer for the same query, if any (G-06 §7).
import type { ClientErrorCode, ApiResult } from '$lib/party/api';
import type { SearchLibraryResult, SearchOnlineResult, SearchSuggestions, Song } from '$lib/contract';

/** D-36's limits: `q` over 100 characters is refused, and online search needs 3. */
export const Q_MAX = 100;
export const ONLINE_MIN = 3;
/** A query that stays this long is one the person settled on, so it may feed their recent searches (#2498). */
export const LOG_AFTER_MS = 2_000;
/** G-06 §7: a part that hasn't answered in 8 s is an `internal` error, with Try again, not a skeleton for good. */
export const PART_TIMEOUT_MS = 8_000;

/** The query as matched and as written to `?q=`: trimmed, at most 100 characters. */
export const cleanQ = (raw: string): string => raw.trim().slice(0, Q_MAX);

export type Part<T> =
	| { status: 'idle' }
	| { status: 'loading' }
	| { status: 'ok'; data: T }
	| { status: 'error'; code: ClientErrorCode }
	/** Offline with nothing kept for this query. */
	| { status: 'offline' };

type Get = <T>(path: string, signal: AbortSignal) => Promise<ApiResult<T>>;

export class SearchRun {
	q = $state('');
	library = $state<Part<SearchLibraryResult>>({ status: 'idle' });
	online = $state<Part<SearchOnlineResult>>({ status: 'idle' });
	suggest = $state<Part<SearchSuggestions>>({ status: 'idle' });

	#get: Get;
	#isOnline: () => boolean;
	#ctl: AbortController | null = null;
	// Read only inside set(), never in a template or effect, so a plain Map: nothing needs to rerun when it changes.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#cache = new Map<string, SearchLibraryResult>();
	#logAfterMs: number;
	#timeoutMs: number;
	#logTimer: ReturnType<typeof setTimeout> | undefined;
	#logged = '';

	constructor(o: { get: Get; isOnline: () => boolean; logAfterMs?: number; timeoutMs?: number }) {
		this.#get = o.get;
		this.#isOnline = o.isOnline;
		this.#logAfterMs = o.logAfterMs ?? LOG_AFTER_MS;
		this.#timeoutMs = o.timeoutMs ?? PART_TIMEOUT_MS;
	}

	/** One part's request, ended as `internal` once it has waited `timeoutMs`, and aborted then too so a phone with few
	 *  sockets gets the connection back (the #4948 review). A newer query still aborts it. */
	#part<T>(path: string, signal: AbortSignal): Promise<ApiResult<T>> {
		const own = new AbortController();
		const stop = () => own.abort();
		signal.addEventListener('abort', stop, { once: true });
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<ApiResult<T>>((resolve) => {
			timer = setTimeout(() => {
				resolve({ ok: false, code: 'internal', retryable: true });
				own.abort();
			}, this.#timeoutMs);
		});
		return Promise.race([this.#get<T>(path, own.signal), late]).finally(() => {
			clearTimeout(timer);
			signal.removeEventListener('abort', stop);
		});
	}

	/** Run `raw` (already debounced by the field). Resolves when both parts have answered. */
	async set(raw: string): Promise<void> {
		const q = cleanQ(raw);
		this.q = q;
		clearTimeout(this.#logTimer);
		this.#ctl?.abort();
		const ctl = new AbortController();
		this.#ctl = ctl;
		const live = () => this.#ctl === ctl;
		if (!q) {
			this.library = { status: 'idle' };
			this.online = { status: 'idle' };
			return this.#suggestions(ctl.signal, live);
		}
		const enc = encodeURIComponent(q);
		if (!this.#isOnline()) {
			const kept = this.#cache.get(q);
			this.library = kept ? { status: 'ok', data: kept } : { status: 'offline' };
			this.online = { status: 'offline' };
			return;
		}
		// G-06 §7: a `rate_limited` part keeps the last results it had, and the next key asks again (#4997).
		const before = { library: this.library, online: this.online };
		const keeps = <T>(r: ApiResult<T>, was: Part<T>) => !r.ok && r.code === 'rate_limited' && was.status === 'ok';
		this.library = { status: 'loading' };
		this.online = q.length >= ONLINE_MIN ? { status: 'loading' } : { status: 'idle' };
		const lib = this.#part<SearchLibraryResult>(`/api/songs/search?q=${enc}&part=library`, ctl.signal).then((r) => {
			if (!live()) return;
			if (keeps(r, before.library)) return void (this.library = before.library);
			if (r.ok) this.#cache.set(q, r.data);
			this.library = r.ok ? { status: 'ok', data: r.data } : { status: 'error', code: r.code };
			if (r.ok && r.data.total > 0) this.#logTimer = setTimeout(() => this.keep(), this.#logAfterMs);
		});
		const onl =
			q.length >= ONLINE_MIN
				? this.#part<SearchOnlineResult>(`/api/songs/search?q=${enc}&part=online`, ctl.signal).then((r) => {
						if (!live()) return;
						if (keeps(r, before.online)) return void (this.online = before.online);
						this.online = r.ok ? { status: 'ok', data: r.data } : { status: 'error', code: r.code };
					})
				: Promise.resolve();
		await Promise.all([lib, onl]);
	}

	/** The connection came back: run the same query again for its online part (and a fresh library one). */
	retry(): Promise<void> {
		return this.set(this.q);
	}

	/** The connection dropped under this query: the online part says it waits (G-06 §7, AT-10); library rows already
	 *  shown stay, and a library part still on its way gives way to the kept answer, if any. */
	wentOffline(): void {
		if (!this.q) return;
		const wasLoading = this.library.status === 'loading';
		this.stop();
		if (wasLoading) {
			const kept = this.#cache.get(this.q);
			this.library = kept ? { status: 'ok', data: kept } : { status: 'offline' };
		}
		this.online = { status: 'offline' };
	}

	/** The person settled on this query (it stayed, or they added a result): tell the server once, so it may feed their
	 *  recent searches. The requests typing sends are never logged (D-36, #2498). */
	keep(): void {
		clearTimeout(this.#logTimer);
		const lib = this.library;
		if (!this.q || this.#logged === this.q || lib.status !== 'ok' || !lib.data.total || !this.#isOnline()) return;
		this.#logged = this.q;
		const path = `/api/songs/search?q=${encodeURIComponent(this.q)}&part=library&log=1`;
		void this.#get(path, new AbortController().signal);
	}

	stop(): void {
		clearTimeout(this.#logTimer);
		this.#ctl?.abort();
		this.#ctl = null;
	}

	async #suggestions(signal: AbortSignal, live: () => boolean): Promise<void> {
		if (this.suggest.status === 'ok' || !this.#isOnline()) return;
		this.suggest = { status: 'loading' };
		const r = await this.#part<SearchSuggestions>('/api/songs/search?q=', signal);
		if (!live()) return;
		this.suggest = r.ok ? { status: 'ok', data: r.data } : { status: 'error', code: r.code };
	}
}

/** The library part's playable rows split by group: `ready` heads Ready tonight, and `prep` (a song still being made)
 *  heads Not ready yet, above the online rows. `state` is the song's state now (Search passes the store's). */
export function splitLibrary<T extends Pick<Song, 'state'>>(
	list: T[],
	state: (s: T) => Song['state'] = (s) => s.state
) {
	return { ready: list.filter((s) => state(s) !== 'prep'), prep: list.filter((s) => state(s) === 'prep') };
}

/** The first row Search draws, in group order (ready, then Not ready yet's library and online rows, can't): what a
 *  settled query's banned-song popup asks about (G-06 §12). Undefined while that row isn't known yet; null when there
 *  are no rows. */
export function topRow(
	s: Pick<SearchRun, 'library' | 'online'>,
	state?: (s: Song) => Song['state']
): Song | null | undefined {
	if (s.library.status !== 'ok') return undefined;
	// The states Search draws by (the store's, `state`), so the popup asks about the row that is on top.
	const lib = splitLibrary(s.library.data.ready, state);
	if (lib.ready[0]) return lib.ready[0];
	if (lib.prep[0]) return lib.prep[0];
	if (s.online.status === 'loading') return undefined;
	if (s.online.status === 'ok' && s.online.data.online[0]) return s.online.data.online[0];
	return s.library.data.cant[0] ?? null;
}

/** What Search draws: a query and its two parts. */
export type Shown = Pick<SearchRun, 'q' | 'library' | 'online'>;

/** G-06 §11 (no flash): while a newer query's library part is on its way, the last answered results stay drawn, so each
 *  key doesn't blank the rows; the first query, and one after the field was emptied, still show the skeleton. */
export function holding(was: Shown, now: Shown): Shown {
	return now.library.status === 'loading' && was.library.status === 'ok' ? was : now;
}

/** "No match": every group empty and nothing still on its way (an offline phone says so in the online group instead). */
export function noMatch(s: Pick<SearchRun, 'library' | 'online'>): boolean {
	const lib = s.library.status === 'ok' && s.library.data.ready.length + s.library.data.cant.length === 0;
	const onl = s.online.status === 'idle' || (s.online.status === 'ok' && s.online.data.online.length === 0);
	return lib && onl;
}
