// ENC-NGSET-008 (AT-SET-23): a locked control's tap, or a refused op, says "Maya locked this" in a toast and opens
// nothing. It was C-24's sheet, which the settings handoff removes (settings.md §9).
import type { RoomControl } from '$lib/contract';
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';

export function openLocked(_control: RoomControl): void {
	const by = party.room?.host?.by.singerId;
	toast.info(t.host.locked.toast((by && party.people.get(by)?.firstName) || t.state.someone));
}

/** C-24 §7: one 15 s clock for a quiet host's minutes, so every plate reads the same number. */
export const LOCK_TICK_MS = 15_000;
export const lockClock = $state({ now: 0 });
let holders = 0;
let timer: ReturnType<typeof setInterval> | undefined;

/** From an `$effect` while a countdown shows: re-reads `read` (core's clock) now and every tick until released. */
export function holdLockClock(read: () => number): () => void {
	lockClock.now = read();
	if (holders++ === 0) timer = setInterval(() => (lockClock.now = read()), LOCK_TICK_MS);
	return () => {
		if (--holders === 0) clearInterval(timer);
	};
}
