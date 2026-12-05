// Try again on a song that can't be made (D-11): the old Queue card's own request, `POST /api/process`, which queues
// its making again. The screens move on the server's deltas (the song reads `prep`, the turn `preparing`).
import { api } from '$lib/party/api';
import { t } from '$lib/copy';
import { toast } from '$lib/components/enc/toast/toast';

export async function remake(mediaId: string): Promise<void> {
	const res = await api.post('/api/process', { mediaId });
	if (res.ok) return;
	// 429 is the singer's cap on songs being made at once (`processRefusal`): waiting is the way on, not a retry.
	if (res.code === 'rate_limited') toast.info(t.line.retryCap);
	else toast.fail(t.line.retryFailed, { onretry: () => void remake(mediaId) });
}
