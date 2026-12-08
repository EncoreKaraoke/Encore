import { expect, it } from 'bun:test';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { syncEvent } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import { graceMsOf } from '$lib/contract';

const NOW = 1_000_000;
const GRACE = graceMsOf(90);
/** Nobody holds songs unless a test says so. */
const noSongs = (_id: string) => false;
const sweep = (
	p: PresenceTracker,
	now = NOW,
	hasPendingSongs: (singerId: string) => boolean = noSongs,
	graceMs = GRACE
	// These cases are about the grace clock, so a dropped phone reads away at once; the 60 s is its own test.
) => p.evaluate({ now, graceMs, hasPendingSongs, awayAfterMs: 0 });

it('D-20: a dropped phone stays here for 60 s, then reads away with its drop time, and back is here at once', () => {
	const p = new PresenceTracker();
	const at = (now: number) => p.evaluate({ now, graceMs: GRACE, hasPendingSongs: noSongs, awayAfterMs: 60_000 });
	p.connect('s1');
	p.disconnect('s1', NOW);
	expect(at(NOW + 59_999)).toEqual({ here: ['s1'], away: [], gone: [] });
	expect(at(NOW + 60_000)).toEqual({ here: [], away: ['s1'], gone: [] });
	expect(p.awaySinceOf('s1')).toBe(NOW);
	p.connect('s1');
	expect(at(NOW + 61_000)).toEqual({ here: ['s1'], away: [], gone: [] });
	expect(p.awaySinceOf('s1')).toBeUndefined();
});

it('D-20: an open socket quiet for 60 s reads away since its last beat, and its next frame brings them back', () => {
	const p = new PresenceTracker();
	const at = (now: number) => p.evaluate({ now, graceMs: GRACE, hasPendingSongs: noSongs, quietAfterMs: 60_000 });
	p.connect('s1', NOW);
	expect(p.beat('s1', NOW + 15_000)).toBe(false);
	expect(at(NOW + 74_999)).toEqual({ here: ['s1'], away: [], gone: [] });
	expect(at(NOW + 75_000)).toEqual({ here: [], away: ['s1'], gone: [] });
	expect(p.awaySinceOf('s1', NOW + 75_000)).toBe(NOW + 15_000);
	expect(p.beat('s1', NOW + 80_000)).toBe(true);
	expect(at(NOW + 80_000)).toEqual({ here: ['s1'], away: [], gone: [] });
	expect(p.awaySinceOf('s1', NOW + 80_000)).toBeUndefined();
});

it('D-20: a quiet phone past the grace stays away while its socket is open, and goes once it closes', () => {
	const p = new PresenceTracker();
	const graceMs = 5 * 60_000;
	const at = (now: number) => p.evaluate({ now, graceMs, hasPendingSongs: noSongs, quietAfterMs: 60_000 });
	p.connect('s1', NOW);
	at(NOW + 60_000); // quiet: the grace clock starts
	expect(at(NOW + 60_000 + graceMs)).toEqual({ here: [], away: ['s1'], gone: [] });
	p.disconnect('s1', NOW + 60_000 + graceMs);
	expect(at(NOW + 60_001 + graceMs).gone).toEqual(['s1']);
});

it('D-20: a new tab beside a quiet one reports them back', () => {
	const p = new PresenceTracker();
	p.connect('s1', NOW);
	expect(p.connect('s1', NOW + 60_000)).toBe(true);
	expect(p.connect('s1', NOW + 61_000)).toBe(false);
});

it('PresenceTracker sockets: a singer becomes here on their first socket and away on their last', () => {
	const p = new PresenceTracker();
	expect(p.online()).toEqual([]);

	expect(p.connect('s1')).toBe(true); // newly here → broadcast
	expect(p.online()).toEqual(['s1']);

	expect(p.disconnect('s1', NOW)).toBe(true); // newly away → broadcast
	expect(p.online()).toEqual([]);
});

it('PresenceTracker sockets — ref-counts multiple sockets: a second tab does not re-announce, one close does not remove', () => {
	const p = new PresenceTracker();
	expect(p.connect('s1')).toBe(true);
	expect(p.connect('s1')).toBe(false); // already here — nothing changed
	expect(p.sockets('s1')).toBe(2);

	// closing ONE of two sockets must keep them in the roster (the reconnect case)
	expect(p.disconnect('s1', NOW)).toBe(false);
	expect(p.online()).toEqual(['s1']);
	expect(p.sockets('s1')).toBe(1);

	expect(p.disconnect('s1', NOW)).toBe(true); // last one out
	expect(p.online()).toEqual([]);
});

it('PresenceTracker sockets: tracks singers independently and reports arrival order', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.connect('maya');
	p.connect('devon');
	expect(p.online()).toEqual(['dana', 'maya', 'devon']);

	p.disconnect('maya', NOW);
	expect(p.online()).toEqual(['dana', 'devon']);
});

it('PresenceTracker sockets: disconnect for an unknown singer is a no-op, not a phantom entry', () => {
	const p = new PresenceTracker();
	expect(p.disconnect('never-connected', NOW)).toBe(false);
	expect(p.online()).toEqual([]);
	expect(sweep(p).away).toEqual([]);
});

it('PresenceTracker sockets: a double disconnect does not re-announce or go negative', () => {
	const p = new PresenceTracker();
	p.connect('s1');
	expect(p.disconnect('s1', NOW)).toBe(true);
	expect(p.disconnect('s1', NOW)).toBe(false); // already away
	expect(p.sockets('s1')).toBe(0);
});

it('PresenceTracker sockets: re-joining after going away works (no stuck zero entry)', () => {
	const p = new PresenceTracker();
	p.connect('s1');
	p.disconnect('s1', NOW);
	expect(p.connect('s1')).toBe(true); // announced again
	expect(p.online()).toEqual(['s1']);
	expect(p.sockets('s1')).toBe(1);
});

it('membership: away is not gone — losing the last socket makes a singer away, and the sweep keeps them there', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);

	const snap = sweep(p, NOW + 1000);
	expect(snap.here).toEqual([]);
	expect(snap.away).toEqual(['dana']); // a locked phone is still in the room
	expect(snap.gone).toEqual([]);
});

it('membership: away is not gone — a singer holding a queued song never starts a clock, however long they are away', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);

	const withSongs = () => true;
	expect(sweep(p, NOW + GRACE * 5, withSongs).away).toEqual(['dana']);
	expect(sweep(p, NOW + GRACE * 50, withSongs).gone).toEqual([]);
});

it('membership: away is not gone — the clock starts when their last song leaves the queue, and expiry follows from there', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);

	// away with songs for an hour: no clock
	let pending = true;
	sweep(p, NOW + graceMsOf(60), () => pending);

	// her last song plays; the clock starts on the next sweep
	pending = false;
	const drained = NOW + graceMsOf(60);
	expect(sweep(p, drained, noSongs).away).toEqual(['dana']);

	// ...and it runs from the drain, NOT from when she disconnected an hour earlier
	expect(sweep(p, drained + GRACE - 1000, noSongs).away).toEqual(['dana']);
	expect(sweep(p, drained + GRACE, noSongs).gone).toEqual(['dana']);
});

it('membership: away is not gone — re-queueing a song while away clears a running clock', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);
	sweep(p, NOW, noSongs); // clock starts

	// somebody queues a song on her behalf, or she reconnects briefly and adds one
	let pending = true;
	expect(sweep(p, NOW + GRACE * 2, () => pending).away).toEqual(['dana']);

	// the clock restarts from the NEW drain, so the earlier elapsed time is not carried over
	pending = false;
	const redrained = NOW + GRACE * 2;
	expect(sweep(p, redrained, noSongs).away).toEqual(['dana']);
	expect(sweep(p, redrained + GRACE - 1, noSongs).away).toEqual(['dana']);
	expect(sweep(p, redrained + GRACE, noSongs).gone).toEqual(['dana']);
});

it('membership: away is not gone — reconnecting cancels the clock outright rather than pausing it', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);
	sweep(p, NOW, noSongs); // clock started

	// most of the window burns down, then she comes back
	sweep(p, NOW + GRACE - 1000, noSongs);
	p.connect('dana');
	expect(sweep(p, NOW + GRACE - 1000, noSongs).here).toEqual(['dana']);

	// dropping again gives a FULL window — a stale start time would expire her almost immediately
	const second = NOW + GRACE;
	p.disconnect('dana', second);
	sweep(p, second, noSongs);
	expect(sweep(p, second + GRACE - 1, noSongs).away).toEqual(['dana']);
	expect(sweep(p, second + GRACE, noSongs).gone).toEqual(['dana']);
});

it('membership: away is not gone — a reconnect that re-drops inside one sweep interval still gets a full fresh window', () => {
	// The pocket case: a phone wakes on a notification and re-locks before the next 20s sweep, so no sweep runs
	// between the reconnect and the re-drop. connect() must clear the running clock outright — merely pausing
	// carries the stale start over and expires her a full window early.
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);
	sweep(p, NOW, noSongs); // clock starts at NOW

	// she reconnects most of the way through the window, then re-drops WITHOUT any sweep in between
	const back = NOW + GRACE - 1000;
	p.connect('dana');
	const redrop = back; // re-locks immediately; no sweep has cleared the stale clock
	p.disconnect('dana', redrop);

	// Fixture, not the discriminator: at GRACE - 1000 even a carried-over clock still reads below grace.
	expect(sweep(p, redrop, noSongs).away).toEqual(['dana']);
	// THE DISCRIMINATOR: a carried-over clockStartedAt of NOW reads elapsed 2*GRACE - 1001 >= grace here and
	// would already have expired her, a full window early.
	expect(sweep(p, redrop + GRACE - 1, noSongs).away).toEqual(['dana']);
	// ...and she does expire once the fresh window is spent, so a clock must exist at all.
	expect(sweep(p, redrop + GRACE, noSongs).gone).toEqual(['dana']);
});

it('membership: away is not gone — a gone singer is forgotten, so the map stays bounded over a long night', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);
	sweep(p, NOW, noSongs);
	expect(sweep(p, NOW + GRACE, noSongs).gone).toEqual(['dana']);

	// reported gone exactly once; afterwards she is simply not a member
	const after = sweep(p, NOW + GRACE * 2, noSongs);
	expect(after.gone).toEqual([]);
	expect(after.away).toEqual([]);
	expect(p.stateOf('dana', NOW + GRACE * 2, GRACE, false)).toBe('gone');
});

it('membership: away is not gone — zero grace still keeps a singer while songs are pending, then drops them at the drain', () => {
	const p = new PresenceTracker();
	p.connect('dana');
	p.disconnect('dana', NOW);

	let pending = true;
	expect(sweep(p, NOW + 60_000, () => pending, 0).away).toEqual(['dana']);
	pending = false;
	expect(sweep(p, NOW + 60_000, noSongs, 0).gone).toEqual(['dana']);
});

it('membership: away is not gone — here, away and gone are reported together for a mixed room', () => {
	const p = new PresenceTracker();
	p.connect('here-now');
	p.connect('has-songs');
	p.connect('expired');
	p.disconnect('has-songs', NOW);
	p.disconnect('expired', NOW);
	sweep(p, NOW, (id) => id === 'has-songs');

	const snap = sweep(p, NOW + GRACE, (id) => id === 'has-songs');
	expect(snap.here).toEqual(['here-now']);
	expect(snap.away).toEqual(['has-songs']);
	expect(snap.gone).toEqual(['expired']);
});

// A TV or phone connecting mid-party gets the roster from queue:sync, not from the next membership change —
// otherwise a quiet room renders an empty roster until someone joins or leaves.
it('membership rides the sync handshake: syncEvent carries both the here and away snapshots', () => {
	const state = new AuthoritativeState();
	const ev = syncEvent(state, {
		mediaById: new Map(),
		listOnline: () => ['kai', 'maya'],
		listAway: () => ['dana']
	});
	expect(ev.online).toEqual(['kai', 'maya']);
	expect(ev.away).toEqual(['dana']);
});

it('membership rides the sync handshake: omits both entirely when no membership dep is wired, so a client keeps what it has', () => {
	const ev = syncEvent(new AuthoritativeState(), { mediaById: new Map() });
	expect(ev.online).toBeUndefined();
	expect(ev.away).toBeUndefined();
});
