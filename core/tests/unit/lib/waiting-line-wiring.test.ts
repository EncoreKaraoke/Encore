import { expect, test } from 'bun:test';
import { socketSource } from '$test';

/*
 * guard: the WIRING between `waitingTurns`/`stuckTurnsLines` (tested as functions in waiting-turns.test.ts) and what
 * reads them. Source scans, because the component-mount harness is gone (bunfig.toml records why). The old phone strip
 * went with the old dock (#3194), the old TV lobby with the TV switch (ENC-TVC-090) and the old SongRow with the old
 * gallery; the TV's waiting line is the TV store's, driven end to end by its T- specs.
 */

test('a worker leaving reaches the verdict a reload would give', () => {
	// The close path goes through the hub, which re-tells "no maker" when the last capable worker leaves.
	expect(socketSource()).toContain(
		'app.workerHub.workerLeft(() => releaseWorkerSocket(workerSockets, app.workers, workerId, ws), workerId);'
	);
});
