// #3823: a phone whose socket went QUIET (a locked phone, D-20) already reads away since its last beat. When that
// socket finally closes, the person stays away since that beat: the close is not a fresh "dropped under a minute ago".
import { expect, it } from 'bun:test';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { graceMsOf } from '$lib/contract';

const NOW = 1_000_000;
const GRACE = graceMsOf(90);
/** Ana holds a waiting song, so she stays in the room (away) rather than going. */
const pending = (_id: string) => true;

function tracker() {
	const p = new PresenceTracker();
	const at = (now: number) =>
		p.evaluate({ now, graceMs: GRACE, hasPendingSongs: pending, awayAfterMs: 60_000, quietAfterMs: 60_000 });
	return { p, at };
}

it('a quiet phone that read away stays away when its socket then closes, away since its last beat', () => {
	const { p, at } = tracker();
	p.connect('ana', NOW);
	// Locked in a pocket: the socket stays open but says nothing. Past 60 s she reads away.
	expect(at(NOW + 70_000)).toEqual({ here: [], away: ['ana'], gone: [] });
	// The OS finally drops the socket, minutes after the last frame.
	p.disconnect('ana', NOW + 180_000);
	expect(at(NOW + 181_000)).toEqual({ here: [], away: ['ana'], gone: [] });
	expect(p.awaySinceOf('ana')).toBe(NOW);
});

it('a phone that was talking until its socket closed is still here for the first minute, away since the close', () => {
	const { p, at } = tracker();
	p.connect('ana', NOW);
	p.beat('ana', NOW + 30_000);
	p.disconnect('ana', NOW + 40_000);
	expect(at(NOW + 41_000)).toEqual({ here: ['ana'], away: [], gone: [] });
	expect(p.awaySinceOf('ana')).toBe(NOW + 40_000);
});
