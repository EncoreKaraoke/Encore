// Proposal 11, PR 2: a held turn. The old tabs' sheet and the /queue row that said it are gone (ENC-TURN-090, and the
// old dock's removal): G-25 Song didn't play on `/turn` says it on the new phone.
import { expect, test } from 'bun:test';
import { read } from '$test';
import { legacyEntry, type LegacyEntry } from '$lib/ws/legacy-adapter';

// The old screens' shimmed rows (DL-BLD-38): a `picking` turn reads as a held `queued` one.
const e = (id: string, singerId: string, rotationSeq: number, over: Partial<LegacyEntry> = {}): LegacyEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq,
	addedAt: rotationSeq,
	...over
});

test('what the server sends, `picking`, reaches the old rows as a held turn through the shim', () => {
	const picking = legacyEntry({ ...e('t', 'theo', 1), status: 'picking', retries: 1 });
	expect(picking).toMatchObject({ status: 'queued', playFailed: true, playFailures: 1 });
	expect(legacyEntry(e('a', 'ana', 0))).toMatchObject({ status: 'queued', playFailed: false, playFailures: 0 });
});

const layout = read('src/routes/(phone)/+layout.svelte');

test('ENC-TURN-090: the old pages draw no turn sheet of their own', () => {
	expect(layout).not.toMatch(/SongDidntPlay|YoureUpFlood|DockTurn/);
});
