// H-09 End the night, from the Room sheet (H-05) and the Room settings hub (C-01). End now: the finale toast with the
// TV's line, and /ended in this entry's place, where Night saved has the minute's Undo (§6, AR-30). One more song,
// then end: the next song is the last. A failure throws its code, so the confirm shows it and stays open.
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { toast } from '$lib/components/enc/toast/toast';
import { finishMoment } from '$lib/client/shell/history.svelte';
import Moon from '$lib/components/enc/icons/Moon.svelte';

export async function endNight(myName: string): Promise<void> {
	const res = await api.post<{ undoUntil: string }>('/api/room/night/end');
	if (!res.ok) throw { code: res.code };
	toast.info(t.toast.endNight, { icon: Moon, tv: t.notice.endNight({ by: myName }) });
	await finishMoment('/ended');
}

/** D-39: `room.patch {endAfter}`; the TV marks the next song "Last song". The page under the confirm stays. */
export async function lastSong(): Promise<void> {
	const res = await api.post('/api/room/night/end', { when: 'after-next' });
	if (!res.ok) throw { code: res.code };
	toast.info(t.toast.lastSong);
}
