// sweep6: the write-behind timer's flush retries a failed write with backoff, because "memory stays authoritative".
// `flushNow()` (night-end.ts's close, and shutdown) clears the pending timer BEFORE it writes, and a throw from the write
// leaves nothing scheduled. With no later mutation, the room's last changes (End the night's removed turns) are never
// written, and a restart brings them back.
import { expect, test } from 'bun:test';
import type { PlaybackState, QueueEntry } from '$lib/contract';
import { AuthoritativeState } from '$lib/server/state/store';

const entry = (id: string, i: number): QueueEntry => ({
	id,
	mediaId: 'm' + i,
	singerId: 's' + i,
	status: 'queued',
	rotationSeq: i,
	addedAt: i + 1
});

test('a flushNow whose write fails (SQLITE_BUSY) is retried, as the timer flush is', async () => {
	const written: { entries: QueueEntry[]; playback: PlaybackState }[] = [];
	let failNext = false;
	const state = new AuthoritativeState(
		{
			persist(snap) {
				if (failNext) {
					failNext = false;
					throw new Error('SQLITE_BUSY: database is locked');
				}
				written.push(snap);
			}
		},
		5
	);
	state.hydrate([entry('a', 0), entry('b', 1)], null);

	// closeNight: the waiting turns are removed, then flushed "on disk now".
	state.applyQueueOp({ op: 'line.remove', id: 'a' });
	state.applyQueueOp({ op: 'line.remove', id: 'b' });
	failNext = true;
	expect(() => state.flushNow()).toThrow('SQLITE_BUSY');

	// Well past every backoff the timer flush would use for a first failure.
	await Bun.sleep(100);
	expect(written.at(-1)?.entries).toEqual([]);
});
