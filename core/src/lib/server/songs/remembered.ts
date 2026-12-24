// NEW-05 over D-37: the key and guide a song is added at. A setting the singer saved wins; else the newest finished
// performance's; else key 0 and the room's guide. One read for `line.add` and `GET /api/me/songs`, so the list
// shows exactly what an add would use. See docs/SERVER.md#your-night.
import type { EncoreApp } from '../app';
import type { HistoryOwner } from '../nights/repository';
import { lastFinishedOf } from '../realtime';
import type { SongPrefs } from '../../contract/nights';

/** What each of the owner's songs is added at, read once for the whole list. */
export function rememberedFor(app: Pick<EncoreApp, 'nights'>, owner: HistoryOwner): (mediaId: string) => SongPrefs {
	const set = app.nights.prefs.allFor(owner);
	const turns = app.nights.turnsFor(owner);
	return (mediaId) => {
		const saved = set.get(mediaId);
		if (saved) return saved;
		const last = lastFinishedOf(turns, mediaId);
		return { keyShift: last?.keyShift ?? 0, guideLevel: last?.guideLevel ?? null };
	};
}
