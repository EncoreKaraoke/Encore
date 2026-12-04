// H-09 End the night, from the Room sheet (H-05) and the Room settings hub (C-01): the op, then the 1-minute Undo toast
// that the TV also shows. A failure throws its code, so the confirm shows it and stays open.
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { toast } from '$lib/components/enc/toast/toast';

export async function endNight(myName: string): Promise<void> {
	const res = await api.post<{ undoUntil: string }>('/api/room/night/end');
	if (!res.ok) throw { code: res.code };
	toast.undo(
		t.toast.endNight,
		{ kind: 'local', run: () => void api.delete('/api/room/night/end') },
		{ tv: t.notice.endNight({ by: myName }), durationMs: Date.parse(res.data.undoUntil) - Date.now() }
	);
}
