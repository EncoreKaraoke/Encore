// C9's pure parts (02 C9): the drag release rule (C-SHT-04) and how an Undo is sent (C-TST-02).
import { test, expect } from 'bun:test';
import { releaseCloses, FLING_PX_PER_MS } from '$lib/components/enc/sheet/useSheetDrag.svelte';
import { sendUndo, setUndoSender } from '$lib/components/enc/toast/undo';

test('C-SHT-04: a release closes past half the height or on a downward fling over 0.5 px/ms', () => {
	expect(releaseCloses(201, 400, 0)).toBe(true);
	expect(releaseCloses(199, 400, 0)).toBe(false);
	expect(releaseCloses(20, 400, FLING_PX_PER_MS + 0.01)).toBe(true);
	expect(releaseCloses(20, 400, FLING_PX_PER_MS)).toBe(false);
	expect(releaseCloses(20, 400, -2)).toBe(false);
});

test('C-TST-02: a local Undo runs on the phone; the others go to the sender, or to nothing until one is set', async () => {
	let ran = 0;
	expect(await sendUndo({ kind: 'local', run: () => ran++ })).toEqual({ ok: true });
	expect(ran).toBe(1);

	setUndoSender(null);
	expect(await sendUndo({ kind: 'host', undo: 'u' })).toBeNull();

	const seen: unknown[] = [];
	setUndoSender(async (op) => (seen.push(op), { ok: false, why: 'the song has changed' }));
	expect(await sendUndo({ kind: 'night', undo: 'u2' })).toEqual({ ok: false, why: 'the song has changed' });
	expect(seen).toEqual([{ kind: 'night', undo: 'u2' }]);
	setUndoSender(null);
});
