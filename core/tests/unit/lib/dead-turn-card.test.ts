import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: the `unservable` flag already on the wire has to be carried through the store, or a phone keeps drawing a
 * progress bar for a job the server has already said nobody can run. The old Queue tab's dead-card wiring, which this
 * file also guarded, went with `/queue`. The component-mount harness is gone (bunfig.toml records why), so this is a
 * source scan.
 */

const roomStore = readFileSync(at('src/lib/stores/room.ts'), 'utf8');

test('the store carries `unservable` through to the card kind', () => {
	// On the wire already (`media:status`), read by the TV's `processIsTerminal` all along, discarded by the phone.
	expect(roomStore).toContain('const { mediaId, status, pct, etaSec, unservable } = e;');
	expect(roomStore).toContain('next.set(mediaId, { status, pct, etaSec, unservable });');
	// The four-field destructure that dropped it, which is the shape that drew a live bar for a dead job.
	expect(roomStore).not.toContain('const { mediaId, status, pct, etaSec } = e;');
});
