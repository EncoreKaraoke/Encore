// The #5391 review: `nightsFor`, which the data export's per-night `songs` and the admin page's kept-nights count read,
// counts only songs sung (DL-BLD-59), as the history list does: never a failed turn, a skip under 30 s or a song cut
// by End now (#5357). A night with no song sung is not one of the owner's.
import { expect, test } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { NIGHT_GAP_MS, NightLog, type Turn } from '$lib/server/nights/repository';

const T0 = 1_700_000_000_000;
const turn = (entryId: string, end: Turn['end'], startedAt: number, playedMs: number): Turn => ({
	roomId: 'room-1',
	singerId: 'theo',
	personId: 'p-theo',
	mediaId: 'm1',
	entryId,
	startedAt,
	endedAt: startedAt + playedMs,
	end,
	keyShift: 0,
	guideLevel: null
});

test('a night counts its songs sung only, with their times; a night of a cut song alone is none', () => {
	const log = new NightLog(seedRows(migratedDb(), { rooms: ['room-1'], people: ['p-theo'], participants: ['theo'] }));
	const play = (t: Turn) => log.record(t, log.take(t.entryId));
	// Night 1: one finished, one skipped after 40 s (sung), one skipped at 10 s, one failed, one cut by End now.
	play(turn('e1', 'finished', T0, 180_000));
	play(turn('e2', 'skipped', T0 + 200_000, 40_000));
	play(turn('e3', 'skipped', T0 + 300_000, 10_000));
	play(turn('e4', 'failed', T0 + 400_000, 1_000));
	play(turn('e5', 'cut', T0 + 500_000, 120_000));
	// Night 2, a gap later: only a song cut by End now.
	const later = T0 + NIGHT_GAP_MS + 3_600_000;
	play(turn('e6', 'cut', later, 90_000));

	for (const owner of [
		{ singerId: 'theo', personId: null },
		{ singerId: '', personId: 'p-theo' }
	]) {
		const nights = log.nightsFor(owner);
		expect(nights).toHaveLength(1);
		expect(nights[0]).toMatchObject({ songs: 2, startedAt: T0, endedAt: T0 + 240_000 });
	}
});
