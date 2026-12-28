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
/** A rate-limited query asks again after the server's `Retry-After: 1`. */
export const RATE_RETRY_MS = 1_000;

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
	/** NEW-04: Load more under the online rows. `paged` once a later page was added, so its end can say so. */
	more = $state<{ status: 'idle' | 'loading'; paged: boolean }>({ status: 'idle', paged: false });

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
	#rateRetryMs: number;
	#retryTimer: ReturnType<typeof setTimeout> | undefined;
	/** Each part's last answer, whichever query it was for: what a rate-limited part shows instead. */
	#last: { library: Part<SearchLibraryResult> | null; online: Part<SearchOnlineResult> | null } = {
		library: null,
		online: null
	};

	constructor(o: { get: Get; isOnline: () => boolean; logAfterMs?: number; timeoutMs?: number; rateRetryMs?: number }) {
		this.#get = o.get;
		this.#isOnline = o.isOnline;
		this.#logAfterMs = o.logAfterMs ?? LOG_AFTER_MS;
		this.#timeoutMs = o.timeoutMs ?? PART_TIMEOUT_MS;
		this.#rateRetryMs = o.rateRetryMs ?? RATE_RETRY_MS;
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
	set(raw: string): Promise<void> {
		return this.#run(raw, { library: true, online: true });
	}

	/** `set`, asking only the parts `ask` names: a rate limit's retry asks again only the part that was limited, and
	 *  the other keeps its answer for the same query. */
	async #run(raw: string, ask: Record<'library' | 'online', boolean>): Promise<void> {
		const q = cleanQ(raw);
		this.q = q;
		// The library answer's settle timer stays when only the online part is asked again.
		if (ask.library) clearTimeout(this.#logTimer);
		clearTimeout(this.#retryTimer);
		this.#ctl?.abort();
		const ctl = new AbortController();
		this.#ctl = ctl;
		const live = () => this.#ctl === ctl;
		// The abort above drops any page in flight, a library-only retry's too, so Load more always comes back.
		this.more = { status: 'idle', paged: ask.online ? false : this.more.paged };
		if (!q) {
			// After the field is emptied, the next query's first answer is its own (§11's skeleton, nothing kept).
			this.#last = { library: null, online: null };
			this.library = { status: 'idle' };
			this.online = { status: 'idle' };
			return this.#suggestions(ctl.signal, live);
		}
		const enc = encodeURIComponent(q);
		const asksOnline = q.length >= ONLINE_MIN;
		if (!this.#isOnline()) {
			const kept = this.#cache.get(q);
			this.library = kept ? { status: 'ok', data: kept } : { status: 'offline' };
			// A query too short to ask online has no online group, offline or not.
			this.online = asksOnline ? { status: 'offline' } : { status: 'idle' };
			return;
		}
		// G-06 §7 (#4997, #5318): a `rate_limited` part keeps the last results that part had, even when the key before
		// was aborted unanswered, and the query asks again once the limit allows, while it is still the one shown.
		const limited = { library: false, online: false };
		const isLimited = (r: ApiResult<unknown>, part: 'library' | 'online') =>
			!r.ok && r.code === 'rate_limited' && (limited[part] = true);
		if (ask.library) this.library = { status: 'loading' };
		if (ask.online) this.online = asksOnline ? { status: 'loading' } : { status: 'idle' };
		const lib = !ask.library
			? Promise.resolve()
			: this.#part<SearchLibraryResult>(`/api/songs/search?q=${enc}&part=library`, ctl.signal).then((r) => {
					if (!live()) return;
					if (isLimited(r, 'library') && this.#last.library) return void (this.library = this.#last.library);
					if (r.ok) this.#cache.set(q, r.data);
					this.library = r.ok ? { status: 'ok', data: r.data } : { status: 'error', code: r.code };
					if (r.ok) this.#last.library = this.library;
					if (r.ok && r.data.total > 0) this.#logTimer = setTimeout(() => this.keep(), this.#logAfterMs);
				});
		const onl =
			asksOnline && ask.online
				? this.#part<SearchOnlineResult>(`/api/songs/search?q=${enc}&part=online`, ctl.signal).then((r) => {
						if (!live()) return;
						if (isLimited(r, 'online') && this.#last.online) return void (this.online = this.#last.online);
						this.online = r.ok ? { status: 'ok', data: r.data } : { status: 'error', code: r.code };
						if (r.ok) this.#last.online = this.online;
					})
				: Promise.resolve();
		await Promise.all([lib, onl]);
		// The server's Retry-After is 1 s; a newer key (or stop) ends the wait, and the next ask may be limited again.
		if ((limited.library || limited.online) && live())
			this.#retryTimer = setTimeout(() => live() && void this.#run(q, limited), this.#rateRetryMs);
	}

	/** NEW-04 (AT-BE-02): the online part's next page, added under the rows already shown, without repeats. A newer
	 *  query, stop or going offline drops it; a failed page puts Load more back, so a tap asks again. */
	async loadMore(): Promise<void> {
		const on = this.online;
		const ctl = this.#ctl;
		if (on.status !== 'ok' || !on.data.next || this.more.status === 'loading' || !ctl || !this.#isOnline()) return;
		const q = this.q;
		const paged = this.more.paged;
		this.more = { status: 'loading', paged };
		const cursor = encodeURIComponent(on.data.next);
		const r = await this.#part<SearchOnlineResult>(
			`/api/songs/search?q=${encodeURIComponent(q)}&part=online&cursor=${cursor}`,
			ctl.signal
		);
		if (this.#ctl !== ctl || this.q !== q) return;
		const now = this.online;
		if (!r.ok || now.status !== 'ok') return void (this.more = { status: 'idle', paged });
		const seen = new Set(now.data.online.map((x) => x.id));
		const online = [...now.data.online, ...r.data.online.filter((x) => !seen.has(x.id))];
		this.online = { status: 'ok', data: { ...r.data, online } };
		this.#last.online = this.online;
		this.more = { status: 'idle', paged: true };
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
		this.online = this.q.length >= ONLINE_MIN ? { status: 'offline' } : { status: 'idle' };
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
		clearTimeout(this.#retryTimer);
		this.#ctl?.abort();
		this.#ctl = null;
		this.more = { status: 'idle', paged: this.more.paged };
	}

	async #suggestions(signal: AbortSignal, live: () => boolean): Promise<void> {
		if (this.suggest.status === 'ok' || !this.#isOnline()) return;
		this.suggest = { status: 'loading' };
		const r = await this.#part<SearchSuggestions>('/api/songs/search?q=', signal);
		if (!live()) return;
		this.suggest = r.ok ? { status: 'ok', data: r.data } : { status: 'error', code: r.code };
	}
}

type Parts = Pick<SearchRun, 'library' | 'online'>;
type StateOf = (s: Song) => Song['state'];

/** Search's groups, by each song's state now (`state`, the store's; Search passes it): Ready tonight, then Not ready
 *  yet's library songs still being made (`prep`) and its online rows, then Can't make tonight. An online hit that is
 *  already a library song goes by its state too, so a ready one is never an online row (#5321). `keep` drops rows
 *  Search hides (the banned row, once its popup opened). `found` is Ready tonight's "{n} found": every library match
 *  the limit may cut (`total`) less the can't-make and still-being-made ones and the hidden one, plus the online
 *  hits that are ready.
 *  shortcut: a still-being-made match the limit cut still counts; the server ranks ready ones first, so that needs
 *  more matches than the limit. */
export function groupsOf(s: Parts, state: StateOf = (x) => x.state, keep: (x: Song) => boolean = () => true) {
	const lib = s.library.status === 'ok' ? s.library.data : { ready: [], cant: [], total: 0 };
	const ready: Song[] = [];
	const prep: Song[] = [];
	const online: Song[] = [];
	const cant = lib.cant.filter(keep);
	let hidden = 0;
	for (const x of lib.ready) {
		if (!keep(x)) hidden++;
		else (state(x) === 'prep' ? prep : ready).push(x);
	}
	const libReady = ready.length;
	// A rate-limited library part shows an earlier query's rows (`#last`), which the online part did not leave out.
	const inLib = new Set([...lib.ready, ...lib.cant].map((x) => x.id));
	for (const x of s.online.status === 'ok' ? s.online.data.online.filter((x) => keep(x) && !inLib.has(x.id)) : []) {
		const now = state(x);
		(now === 'ready' ? ready : now === 'cant' ? cant : online).push(x);
	}
	const found = lib.total - lib.cant.length - prep.length - hidden + (ready.length - libReady);
	return { ready, prep, online, cant, found };
}

/** The first row Search draws, in group order: what a settled query's banned-song popup asks about (G-06 §12).
 *  Undefined while that row isn't known yet (an online answer still on its way may put a ready song above Not ready
 *  yet); null when there are no rows. */
export function topRow(s: Parts, state?: StateOf): Song | null | undefined {
	if (s.library.status !== 'ok') return undefined;
	const g = groupsOf(s, state);
	if (g.ready[0]) return g.ready[0];
	if (s.online.status === 'loading') return undefined;
	return g.prep[0] ?? g.online[0] ?? g.cant[0] ?? null;
}

/** What Search draws: a query and its two parts. */
export type Shown = Pick<SearchRun, 'q' | 'library' | 'online'>;

/** G-06 §11 (no flash): while a newer query's library part is on its way, the last answered results stay drawn, so each
 *  key doesn't blank the rows; the first query, and one after the field was emptied, still show the skeleton. */
export function holding(was: Shown, now: Shown): Shown {
	return now.library.status === 'loading' && was.library.status === 'ok' ? was : now;
}

/** "No match": every group as drawn is empty (after `keep`) and nothing is still on its way. An online part that failed
 *  found nothing either, so the card shows, with its note under it (#5319); an offline phone says so in the online
 *  group instead. */
export function noMatch(s: Parts, state?: StateOf, keep?: (x: Song) => boolean): boolean {
	if (s.library.status !== 'ok' || s.online.status === 'loading' || s.online.status === 'offline') return false;
	const g = groupsOf(s, state, keep);
	return g.ready.length + g.prep.length + g.online.length + g.cant.length === 0;
}
