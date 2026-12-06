import { expect, test } from 'bun:test';
import { socketSource } from '$test';

/*
 * A playback op's refusal goes to its sender alone. The old link's `player:stale` hand-off, and the dock's toast that
 * listened for it, went with the old dock.
 */

test('a playback op is answered to its sender alone, and the old player:command frame has no path left (D-05)', () => {
	// The reject goes on the sending socket; playback-cmd.test.ts proves which code each refusal is.
	const src = socketSource();
	expect(src).toContain("send(ws, { t: 'reject', opId, code: result.code })");
	expect(src).toContain('playbackCmd(ws, frame.opId');
	expect(src).not.toContain("case 'player:command'");
});
