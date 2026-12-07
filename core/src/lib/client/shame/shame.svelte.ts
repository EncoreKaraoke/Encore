// G-06 §12 (D-49): the banned-song popup's one state for the page. A settled search on a banned top row (G-06) or an
// Add the server refused `song_banned` (any screen, through the ops queue) opens it. Private: nothing leaves the phone.
import { tick } from 'svelte';
import { namesTitle, type BanShame, type Song } from '$lib/contract';
import { t } from '$lib/copy';

/** The last pool line this phone showed (G-06 §12), so the next one differs. */
export const LAST_KEY = 'enc.shame.last';
export const PHRASES_PATH = '/api/songs/shame-phrases';

/** A pool line at random, never the one shown last; a pool of one repeats. Null for an empty pool. */
export function nextPhrase(
	pool: readonly string[],
	last: string | null,
	random: () => number = Math.random
): string | null {
	const choices = pool.length > 1 ? pool.filter((p) => p !== last) : pool;
	return choices.length ? choices[Math.floor(random() * choices.length)]! : null;
}

/** Once per query (G-06-AT-18): true the first time a settled `q` has a banned top row whose whole title it names
 *  (#3583), so a pause on "sweet" says no and only "sweet caroline" says yes; an Add of the row still opens the popup
 *  through the server's refusal. Re-renders and upserts of the same `q` say no; another `q` settling in between, then
 *  this one again, says yes. */
export class QueryShame {
	#q: string | null = null;
	#shown = false;

	settle(q: string, top: Pick<Song, 'banned' | 'title'> | undefined): boolean {
		if (q !== this.#q) {
			this.#q = q;
			this.#shown = false;
		}
		if (this.#shown || !top?.banned || !namesTitle(q, top.title)) return false;
		this.#shown = true;
		return true;
	}
}

export interface ShameAsk {
	shame: BanShame;
	title: string;
	/** Pick something else: the search clears `q` and focuses its field. Absent: focus goes back where it was. */
	onPick?: () => void;
	/** Where Fine... sends focus; absent, what had it when it opened. Search names its field, which Enter blurs. */
	returnTo?: HTMLElement | null;
}

export interface OpenShame extends ShameAsk {
	headline: string;
	/** What had focus when it opened: an Add, or the search field. */
	returnTo: HTMLElement | null;
}

interface Deps {
	fetchPool: () => Promise<string[] | null>;
	storage: () => Pick<Storage, 'getItem' | 'setItem'> | null;
	random: () => number;
	focused: () => HTMLElement | null;
}

export class ShamePopup {
	open = $state<OpenShame | null>(null);
	#pool: string[] | null = null;
	#deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async show(ask: ShameAsk): Promise<void> {
		const returnTo = ask.returnTo ?? this.#deps.focused();
		const headline = ask.shame === 'builtin' ? t.shame.builtin.headline : await this.#customHeadline();
		// A song in no store and passed no title still reads as a sentence.
		this.open = { ...ask, title: ask.title || t.shame.thatSong, headline, returnTo };
	}

	/** Pick something else (`pick`), or Fine..., Esc or the scrim. Focus moves once the dialog, and its focus trap, are
	 *  gone. */
	async close(pick: boolean): Promise<void> {
		const was = this.open;
		this.open = null;
		if (!was) return;
		await tick();
		if (pick && was.onPick) was.onPick();
		else was.returnTo?.focus();
	}

	/** The pool, fetched once per session on the first custom popup; a failed fetch is the fallback and tries again. */
	async #customHeadline(): Promise<string> {
		this.#pool ??= await this.#deps.fetchPool().catch(() => null);
		const store = this.#deps.storage();
		const line = this.#pool ? nextPhrase(this.#pool, store?.getItem(LAST_KEY) ?? null, this.#deps.random) : null;
		if (!line) return t.shame.custom.fallback;
		store?.setItem(LAST_KEY, line);
		return line;
	}
}

async function fetchPool(): Promise<string[] | null> {
	const res = await fetch(PHRASES_PATH);
	if (!res.ok) return null;
	const body = (await res.json()) as { data?: { phrases?: unknown } };
	const phrases = body.data?.phrases;
	return Array.isArray(phrases) && phrases.every((p) => typeof p === 'string') ? phrases : null;
}

/** The page's one popup, shared by both route groups' shells. */
export const shamePopup = new ShamePopup({
	fetchPool,
	storage: () => (typeof sessionStorage === 'undefined' ? null : sessionStorage),
	random: Math.random,
	focused: () => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null))
});
