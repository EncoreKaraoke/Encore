// C-SET-01's optimistic value for a control that saves on change (C13 SettingsRow, PicturePicker): the new value
// shows at once and, after the save succeeds, stays shown until the room's own value catches up. The PUT can answer
// before the room's patch lands; dropping the value then shows the old one, and a quick next tap starts from it.
// An earlier echo from the same burst of taps doesn't end the hold; anyone else's change does. A failure rolls back.

/** Whether the room's value `now` ends a hold on `v`: it caught up, or it moved to something this burst didn't send. */
export const endsHold = (now: unknown, v: unknown, from: unknown, sent: readonly unknown[]): boolean =>
	now === v || (now !== from && !sent.includes(now));

export class SaveHold<T> {
	#room: () => T;
	#pending = $state<{ v: T } | null>(null);
	#held = $state(false);
	#from: T | undefined;
	#sent: T[] = [];

	/** `room` reads the room's current value. Construct it while a component initialises (it owns an effect). */
	constructor(room: () => T) {
		this.#room = room;
		$effect(() => {
			const now = this.#room();
			const p = this.#pending;
			if (this.#held && p && endsHold(now, p.v, this.#from, this.#sent)) this.#clear();
		});
	}

	/** The value to draw: the one being saved or held, else the room's. */
	get value(): T {
		return this.#pending ? this.#pending.v : this.#room();
	}

	/** A save of `v` starts (call it before the request). */
	begin(v: T): void {
		if (!this.#pending) {
			this.#from = this.#room();
			this.#sent = [];
		}
		this.#sent.push(v);
		this.#pending = { v };
		this.#held = false;
	}

	/** The latest save answered: hold its value until the room's matches, or roll back on a failure. */
	settle(ok: boolean): void {
		const p = this.#pending;
		if (ok && p && this.#room() !== p.v) this.#held = true;
		else this.#clear();
	}

	#clear(): void {
		this.#pending = null;
		this.#held = false;
		this.#sent = [];
	}
}
