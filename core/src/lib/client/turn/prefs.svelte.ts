// §6 (G-23): a waiting turn's key and guide go together in `turn.prefs` (D-04), shown at once. On deck and Your song
// (ENC-NGNOW-005) both set them, so the optimistic readout lives here. Your latest step shows until its own delta is in:
// the delta for the step before it can still sit in the coalescing window and would step the readout back under your
// thumb (FRONTEND.md: an optimistic value may not move).
import { COALESCE_MS, ops } from '$lib/client/shell/session';
import { party } from '$lib/party/store.svelte';
import { deckPrefsOf } from './deck';

export type TurnPrefsValue = { keyShift: number; guideLevel: number; guidePreset: number | null };

export class TurnPrefs {
	#tap = $state<(TurnPrefsValue & { id: string; n: number }) | null>(null);
	#n = 0;
	readonly #id: () => string | undefined;

	/** Call it while a component sets up: an op in flight when the socket drops never settles, so offline the store's
	 *  value, from the resync, is the truth again. */
	constructor(id: () => string | undefined, offline: () => boolean) {
		this.#id = id;
		$effect(() => {
			if (offline()) this.#tap = null;
		});
	}

	get value(): TurnPrefsValue {
		const id = this.#id();
		const tap = this.#tap;
		if (tap && tap.id === id) return tap;
		const turn = id ? party.turns.get(id) : undefined;
		return { keyShift: turn?.keyShift ?? 0, guideLevel: turn?.guideLevel ?? 0, guidePreset: turn?.guidePreset ?? null };
	}

	/** Sends one change; `message` is the toast the ack shows. */
	set(change: Parameters<typeof deckPrefsOf>[1], message?: string): void {
		const id = this.#id();
		if (!id) return;
		const now = this.value;
		const { keyShift, guideLevel: guidePreset } = deckPrefsOf(now, change);
		// A key change leaves the guide as it plays: the room's default while the turn has no preset of its own.
		const shown = { keyShift, guideLevel: guidePreset ?? now.guideLevel, guidePreset };
		const n = ++this.#n;
		const done = () => void (this.#tap?.n === n && (this.#tap = null));
		const sent = ops()?.run(
			{ op: 'turn.prefs', turnId: id, keyShift, guideLevel: guidePreset },
			{
				apply: () => party.patchTurn(id, shown),
				...(message ? { message } : {}),
				// Landed: its delta is in within one window. Refused: rolled back, so the store's value is the truth again.
				onSettled: (ok) => (ok ? setTimeout(done, COALESCE_MS) : done())
			}
		);
		if (sent) this.#tap = { id, ...shown, n };
	}
}
