// NEW-08 (cheers.md §4, DL-BLD-330): cheers are unlimited. A tap is one cheer. A press held streams 8 a second, which
// the server takes as at most 4 ops a second, each carrying `n` (1-8 cheers of one kind), so a held stream never starves
// the sender's other ops. The combo ("×N") counts one kind's cheers until 1.5 s pass with none. Replaces the cooldown.
// The page's one stream and the buttons' press are `useCheerStream.svelte.ts`.

/** Held, a cheer every this many ms: 8 a second. */
export const HOLD_MS = 125;
/** At most one op this often: under 4 a second. */
export const FLUSH_MS = 300;
/** The most cheers one op carries (`contract/ops.ts`). */
export const MAX_N = 8;
/** The combo ends this long after its last cheer. */
export const COMBO_END_MS = 1_500;

/** Sends `n` cheers of the key the stream was pressed with. */
export type CheerSend = (n: number) => void;

export interface Combo {
	/** The cheer's kind, or `emoji:<emoji>`. */
	key: string;
	n: number;
}

export class CheerStream {
	combo = $state<Combo | null>(null);
	/** While a batch is being sent, the song (turn id) its cheers were pressed for; else null (#6285). */
	sendingFor: string | null = null;
	#tick: (n: number) => void;
	#songOf: () => string | null;
	#song: string | null = null;
	#send: CheerSend | null = null;
	#pending = 0;
	#gate: ReturnType<typeof setTimeout> | null = null;
	#hold: ReturnType<typeof setInterval> | null = null;
	#end: ReturnType<typeof setTimeout> | null = null;

	/** `tick` buzzes each cheer, the `n`th of its combo; `song` is the song on stage, read as each cheer is pressed. */
	constructor(tick: (n: number) => void = () => {}, song: () => string | null = () => null) {
		this.#tick = tick;
		this.#songOf = song;
	}

	/** One cheer of `key`. Another kind, or another song on stage, first sends what is left of the one before (to the
	 *  song it was pressed for) and starts its own combo. */
	cheer(key: string, send: CheerSend): void {
		const song = this.#songOf();
		const same = this.combo?.key === key && this.#song === song;
		if (!same) this.#drain();
		const n = (same ? this.combo!.n : 0) + 1;
		this.combo = { key, n };
		this.#song = song;
		this.#send = send;
		this.#pending++;
		this.#tick(n);
		this.#flush();
		if (this.#end) clearTimeout(this.#end);
		this.#end = setTimeout(() => {
			this.combo = null;
			this.#end = null;
		}, COMBO_END_MS);
	}

	/** A press: one cheer now, then 8 a second until `release`. */
	press(key: string, send: CheerSend): void {
		this.release();
		this.cheer(key, send);
		this.#hold = setInterval(() => this.cheer(key, send), HOLD_MS);
	}

	release(): void {
		if (this.#hold) clearInterval(this.#hold);
		this.#hold = null;
	}

	/** Sends the pending cheers in one op, then holds the next op back for `FLUSH_MS`. */
	#flush(): void {
		if (this.#gate || !this.#pending || !this.#send) return;
		const n = Math.min(this.#pending, MAX_N);
		this.#pending -= n;
		this.#emit(n);
		this.#gate = setTimeout(() => {
			this.#gate = null;
			this.#flush();
		}, FLUSH_MS);
	}

	/** The kind or the song changed: what is left of the one before goes now, ahead of the new one. */
	#drain(): void {
		while (this.#pending && this.#send) {
			const n = Math.min(this.#pending, MAX_N);
			this.#pending -= n;
			this.#emit(n);
		}
		this.#pending = 0;
	}

	/** One batch, sent for the song its cheers were pressed for: `send` reads `sendingFor` while it runs. */
	#emit(n: number): void {
		this.sendingFor = this.#song;
		try {
			this.#send!(n);
		} finally {
			this.sendingFor = null;
		}
	}
}

/** The combo's count on the button for `key`, from ×2 (one tap shows no badge); else 0. */
export function comboOn(stream: CheerStream, key: string): number {
	const c = stream.combo;
	return c && c.key === key && c.n > 1 ? c.n : 0;
}

/** G-27 §5, §7, §11 (#4972): a refused `react` says nothing (`stale` after the song moved on, `forbidden` once
 *  reactions are off). The ops queue's `refusalCopy`: null is silent. */
export function cheerRefusal(): null {
	return null;
}
