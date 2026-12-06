import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: a "Couldn't make karaoke — try again" notice belongs to the guest who ASKED.
 *
 * The defect, reproduced 2/2: phone B joined, did nothing at all, and at t+122s recorded the identical toast for
 * a song phone A had tapped — plus a `encore:process-scars` entry for it. `media:status` is a room-wide broadcast
 * BY DESIGN (worker-hub records why: broadcasting a stall for an unservable `align` on a playable song would
 * regress a ready row on every phone), so the fix is not the fan-out of the STATUS, it is the fan-out of the
 * NOTICE.
 *
 * WHY A SOURCE GUARD for the client half. `RoomLink` is browser-only and `#onMediaStatus` is private — there is
 * no seam to feed an event through, and faking one would test the fake. The SERVER half, which is where the
 * attribution actually reaches the wire, is driven against the real production epilogue in
 * tests/unit/server/jobs/reaper.test.ts; the client half was driven in a real browser with two contexts. What
 * this file holds is the wiring between them, which is the part a later edit can quietly undo.
 */

const events = readFileSync(at('src/lib/contract/core/events.ts'), 'utf8');
const process = readFileSync(at('src/lib/server/jobs/process.ts'), 'utf8');
const hub = readFileSync(at('src/lib/server/jobs/worker-hub.ts'), 'utf8');

test('the contract carries the requester, optionally', () => {
	// Optional, not required: `canceled` publishers (cancel.ts, media/delete.ts) hold no job and must stay
	// compilable without inventing an attribution.
	expect(events).toContain('requestedBy?: string;');
});

test('both paths that can emit `failed` publish it', () => {
	// These are the only two. /api/process publishes `ready` and in-flight stages only, and the two `canceled`
	// publishers emit a status no toast arm reads — a field there would be noise, so its absence is deliberate.
	expect(process).toContain('requestedBy: job.singerId ?? undefined');
	expect(hub).toContain('requestedBy: job.singerId ?? undefined');
	// `?? undefined` and never `job.singerId` bare: the repository stores `singerId: null` for an unattributed
	// job, and a null on the wire contradicts the `requestedBy?: string` the contract declares.
	expect(process).not.toMatch(/requestedBy: job\.singerId\s*[,}\n]/);
	expect(hub).not.toMatch(/requestedBy: job\.singerId\s*[,}\n]/);
});

// The client half (the old room store's requester gate on the toast) went with the old wire (#2177).
