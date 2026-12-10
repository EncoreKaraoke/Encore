// GET /api/audit/[mediaId] — everything this system knows about how ONE song came to be: every
// process, every attempt (including failures), which model ran each step, how long, and every time
// it's been sung. The history is the host's; a joined guest gets the song's catalog row only, and
// anyone else 401. The response SHAPE (AuditAttempt, toAudit, groupProcesses) lives in ./audit-shape
// so it's unit-testable — a +server.ts may only export HTTP method handlers.
import type { RequestHandler } from '@sveltejs/kit';
import { error, json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { latestLyricsNote } from '$lib/server/media/admin-library';
import { groupProcesses } from './audit-shape';
import { keptCount } from '$lib/server/jobs/lyrics-edit';
import { secretMediaFor } from '$lib/server/realtime/surprise';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

export const GET: RequestHandler = async ({ params, cookies }) => {
	const app = getApp();
	const mediaId = params.mediaId;
	if (!mediaId) error(400, 'mediaId required');
	const operator = can({ host: isHost(cookies) }, 'operator:read');
	// Anyone else must be joined to the room on now (#4569).
	const singer = operator ? null : app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!operator && singer?.roomId !== app.activeRoomId) error(401, 'not joined');
	// A waiting Surprise is no song to anyone but its singer, as song detail and the admin lists say (#4569).
	if (secretMediaFor(app.state.entries, singer?.id).has(mediaId)) error(404, 'unknown song');

	const attempts = app.attempts.byMedia(mediaId);
	const media = app.mediaById.get(mediaId) ?? app.media.byId(mediaId) ?? null;
	// A song with no media row AND no attempt history is genuinely unknown — 404 rather than an empty shell, so a typo in the id is distinguishable from a song that simply predates the ledger.
	if (!media && attempts.length === 0) error(404, 'unknown song');
	if (!operator) return json({ media });

	return json({
		media,
		processes: groupProcesses(attempts), // grouped into PROCESSES, the unit a reader thinks in ("the first time, then the upgrade") — a flat attempt list blurs those together
		plays: app.playLog.forMedia(mediaId),
		// Whether history is complete: attempts predate nothing else, so a song processed before the
		// ledger existed shows an empty timeline — saying so beats it reading as "never processed".
		hasHistory: attempts.length > 0,
		// How many lyrics changes Undo can still go back through.
		lyricsUndo: await keptCount(mediaId),
		// Why there are no lyrics, when the worker said (LYRICS_NOTES); the song page tells the host.
		lyricsNote: latestLyricsNote(attempts)
	});
};
