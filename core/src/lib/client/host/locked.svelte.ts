// ENC-NGSET-008 (AT-SET-23): a locked control's tap, or a refused op, says "Maya locked this" in a toast and opens
// nothing. It was C-24's sheet, which the settings handoff removes (settings.md §9); the sheet's Ask {host} rides the
// toast as its action, so a locked control's name ("Skip: locked by Maya. Ask Maya") still says what a tap offers.
// Ask sends D-40's ask for this control; a second ask inside 2 min is a 429 cooldown, shown as the same toast.
import type { RoomControl } from '$lib/contract';
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { api } from '$lib/party/api';
import { toast } from '$lib/components/enc/toast/toast';

const firstName = (id: string | undefined) => (id && party.people.get(id)?.firstName) || t.state.someone;

export function openLocked(control: RoomControl): void {
	const host = party.room?.host?.by.singerId;
	const name = firstName(host);
	if (!host) return void toast.info(t.host.locked.toast(name));
	toast.action(t.host.locked.toast(name), { label: t.host.ask(name), onaction: () => ask(control, name) });
}

async function ask(control: RoomControl, host: string): Promise<void> {
	const res = await api.post('/api/room/host/ask', { control });
	if (!res.ok && res.code !== 'cooldown') return void toast.fail(t.state.couldntSave);
	toast.info(t.toast.host.asked(host, firstName(party.me?.singerId), t.room.hostCard.what(control)));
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
