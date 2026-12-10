// H-09 End the night, from the Room sheet (H-05) and the Room settings hub (C-01). End now: /ended in this entry's
// place, where Night saved says who ended it and has the minute's Undo (§6, AR-30). One more song, then end: the next
// song is the last. A failure throws its code, so the confirm shows it and stays open; `room_ended` (someone ended it
// first) goes to S-07 at once (§5).
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { toast } from '$lib/components/enc/toast/toast';
import { finishMoment } from '$lib/client/shell/history.svelte';

export async function endNight(): Promise<void> {
	const res = await api.post<{ undoUntil: string }>('/api/room/night/end');
	if (!res.ok && res.code !== 'room_ended') throw { code: res.code };
	await finishMoment('/ended');
}

/** D-39: `room.patch {endAfter}`; the TV marks the next song "Last song". The page under the confirm stays. */
export async function lastSong(): Promise<void> {
	const res = await api.post('/api/room/night/end', { when: 'after-next' });
	if (!res.ok) throw { code: res.code };
	toast.info(t.toast.lastSong);
}

/** D-17 Show the night, from the hub's Tonight's moments: T-11 "So far" on the TV, between songs. */
export async function showNight(): Promise<void> {
	const res = await api.post('/api/room/night/show');
	if (res.ok) toast.info(t.room.areas.showNightOn);
	else toast.fail(t.room.areas.showNightFailed);
}
