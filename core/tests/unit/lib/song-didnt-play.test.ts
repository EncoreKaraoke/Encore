// Proposal 11, PR 2, on the old tabs: the singer's held turn keeps its two ways back on their /queue row. The sheet that
// said it on any tab is gone (ENC-TURN-090): G-25 Song didn't play on `/turn` says it on the new phone. Source scans
// for the wiring: no unit test mounts the phone layout (it binds geometry; see its --dock-h note).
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
const queuePage = read('src/routes/(phone)/queue/+page.svelte');

test('ENC-TURN-090: the old tabs draw no turn sheet of their own', () => {
	expect(layout).not.toMatch(/SongDidntPlay|YoureUpFlood|DockTurn/);
});

test('the queue row offers both ways back on MY held turn only', () => {
	expect(queuePage).toContain(
		'onretry={e.singerId === me?.id && canRetryPlay(e) ? () => store?.retryPlay(e.id) : undefined}'
	);
	expect(queuePage).toContain(
		"pickAnotherHref={e.playFailed && e.singerId === me?.id ? pickAnotherHref(resolve('/'), e.id) : undefined}"
	);
});

test('one Pick another link for the held row and the dead card', () => {
	expect(queuePage).not.toMatch(/const pickAnotherHref\s*=/);
});
