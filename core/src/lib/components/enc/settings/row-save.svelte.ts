// C-SET-01's save for one SettingsRow (#5852): the value shows at once, the row shows Saving…, then ✓ Saved for 2 s; a
// failure rolls it back. The saved value stays shown until the room's own value catches up (SaveHold).
import type { ApiError } from '$lib/contract';
import { SaveHold } from '../save-hold.svelte';
import { isLocked } from './settings-row';

export class RowSave {
	status = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	/** Runs the last save again (the error line's Try again). */
	retry: (() => void) | null = null;
	#room: () => unknown;
	#hold: SaveHold<unknown>;
	#draft: () => boolean;
	#onlocked: (err: ApiError) => void;
	#timer: ReturnType<typeof setTimeout> | undefined;
	// Only the latest save settles the row, so an earlier one landing mid-burst never flashes its older value.
	#latest = 0;

	/** Construct it while the row initialises (it owns effects). `draft`: the page saves in one go, so no states. */
	constructor(room: () => unknown, draft: () => boolean, onlocked: (err: ApiError) => void) {
		this.#room = room;
		this.#hold = new SaveHold<unknown>(room);
		this.#draft = draft;
		this.#onlocked = onlocked;
		$effect(() => () => clearTimeout(this.#timer));
	}

	save<T>(v: T, run: (v: T) => Promise<void>): void {
		if (this.#draft()) return void run(v);
		clearTimeout(this.#timer);
		const mine = ++this.#latest;
		this.#hold.begin(v);
		this.status = 'saving';
		this.retry = () => this.save(v, run);
		const settle = (ok: boolean, err?: unknown) => {
			if (mine !== this.#latest) return;
			this.#hold.settle(ok);
			// A lock that landed mid-save: the row rolls back and the toast names the host, not Couldn't save (#5127).
			if (!ok && isLocked(err)) {
				this.status = 'idle';
				this.#onlocked(err);
				return;
			}
			this.status = ok ? 'saved' : 'error';
			if (ok) this.#timer = setTimeout(() => (this.status = 'idle'), 2000);
		};
		run(v).then(
			() => settle(true),
			(e: unknown) => settle(false, e)
		);
	}

	/** `v` is the control's own value, which is the room's; the hold's value wins while there is one. */
	shown<T>(v: T): T {
		const held = this.#hold.value;
		return held === this.#room() ? v : (held as T);
	}
}
