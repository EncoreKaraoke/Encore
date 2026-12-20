// The reaper's 3 s tick (#3910): what core does on its one periodic job timer, besides reaping. getApp() hands it to
// JobReaper as `onTick`; it reads the app only once ticking, which server.ts starts after boot.
import type { EncoreApp } from './app';
import { ATTEMPT_PRUNE_EVERY_MS, ATTEMPT_RETENTION_MS } from './jobs/attempts-repository';
import { deadTurns, DeadTurnWatch, type DeadTurn } from './jobs/dead-turns';
import { dailyWorkerPrune } from './jobs/saved-workers';
import { dailyNightSweep } from './nights/service';
import { dailyPersonPrune } from './people/keep';

/* THE DEAD-TURN SWEEP — READ-ONLY. `deadTurns` (jobs/dead-turns.ts) is the only thing in the system that can tell a turn the rotation will never play from one still cooking, because the test is "no live job can still close the gate" and the ledger that answers it is server-side. IT WRITES NOTHING AND BROADCASTS NOTHING, and both halves are deliberate:
   · NOTHING IS WRITTEN because there is no inconsistency to repair — a dead turn's media is already `stem_status='none'` with its gate settled and nothing in flight, which is the state this system's own invariants say is correct. A write is also the one thing that cannot be taken back: the ~100 such entries on the owner's library copy are spread over ~80 distinct singers (round numbers deliberately — see dead-turns.ts on why the exact counts are not worth pinning in a comment), so a predicate bug that DELETED them destroys turns that many separate people asked for, where the same bug in a reader costs a wrong log line.
   · NOTHING IS BROADCAST because every `queue:sync` already carries the turn's media, so each screen draws the turn from that. The only thing a `media:status` frame could add is 'failed', which would toast the holder about a turn that may have died days ago. The room is not the party missing a witness.
   THE OPERATOR IS, and the boot census in app.ts says why. That is what this prints. */
function deadTurnSweep(app: () => EncoreApp): () => void {
	const deadTurnWatch = new DeadTurnWatch();
	return () => {
		const { state, jobs, mediaById } = app();
		const entries = state.entries;
		// The QUERY is what a quiet pass skips, and only the query: `mediaWithOutstandingJob` is the sole I/O here, and `deadTurns` asks it only about a waiting turn whose song is not ready, so an empty queue, or one of ready songs, never runs it (#4246).
		let outstanding: Set<string> | undefined;
		const dead: DeadTurn[] = deadTurns(entries, mediaById, (mediaId) =>
			(outstanding ??= jobs.mediaWithOutstandingJob()).has(mediaId)
		);
		// THE WATCH IS STEPPED ON EVERY PASS, INCLUDING AN EMPTY ONE, and returning above it would be the bug: its prune is one rule ("a media absent from this pass leaves both sets"), so skipping the call freezes the sets rather than clearing them — a song announced dead, drained from the queue, then re-queued and still dead would never announce again, and the silent first-pass adopt would be deferred to the first non-empty pass. Stepping with the empty set costs nothing and is the honest input: nothing is dead right now.
		// What the watch DECIDES is what counts as news: two consecutive passes (which closes the queue()→process() window with no clock) and once per media (which stops a 3s tick reprinting the standing population forever — that one is the boot census, printed once).
		const newly = deadTurnWatch.step(new Set(dead.map((d) => d.mediaId)));
		if (newly.length === 0) return;
		// Turns, not just songs: one media holds ten of them on the owner's copy, and ten guests is a different sentence from one song.
		const turns = dead.filter((d) => newly.includes(d.mediaId)).length;
		console.warn(
			`[core] ${turns} queued turn(s) over ${newly.length} song(s) can no longer be made ready —` +
				` the rotation will skip them: ${newly.join(', ')}.` +
				' Retryable from the /queue card when the stems gate is the open one; see the predicate note for the' +
				' lyrics-gate case, which this census counts but the card cannot yet offer a way out of'
		);
	};
}

/** The reaper's `onTick`. EVERY tick, not only when sweep() reaps something: dispatch() is event-driven, so on an EMPTY
 *  fleet nothing else ever calls it and a job with no capable worker parks queued forever. The dead-turn sweep rides
 *  the SAME tick rather than taking a timer of its own: core has exactly two periodic timers (this 3s reaper and
 *  MEMBERSHIP_SWEEP_MS in server.ts), and `onTick`'s own doc is written for precisely this class of purely time-based
 *  check. Dispatch runs FIRST because it is what fails an unservable job, so a turn that dies on this tick is seen
 *  dead on this tick rather than one tick later. */
export function reaperTick(app: () => EncoreApp): () => void {
	const sweepDeadTurns = deadTurnSweep(app);
	let lastAttemptPrune = 0;
	let personPrune: (() => void) | null = null;
	let nightSweep: (() => void) | null = null;
	let workerPrune: (() => void) | null = null;
	return () => {
		const a = app();
		// Before dispatch, so a key set on On deck reaches a worker on this tick (#4514).
		a.workerHub.makeKeys();
		a.workerHub.dispatch();
		a.workerHub.settlement.settle();
		sweepDeadTurns();
		const now = a.now();
		if (now - lastAttemptPrune >= ATTEMPT_PRUNE_EVERY_MS) {
			lastAttemptPrune = now;
			a.attempts.pruneFinishedBefore(now - ATTEMPT_RETENTION_MS);
			a.jobs.pruneDead(now);
		}
		// Daily as well as at boot, so a core that runs for months still drops people whose phones all went idle.
		(personPrune ??= dailyPersonPrune(a, now))();
		(nightSweep ??= dailyNightSweep(a, now))();
		(workerPrune ??= dailyWorkerPrune(
			a.savedWorkers,
			(id) => !!a.workers.get(id),
			now,
			() => a.now()
		))();
		// Every tick: an unused grace's salt must not outlive its window (docs/SERVER.md#kept-people).
		a.people.clearExpiredGrace(now);
	};
}
