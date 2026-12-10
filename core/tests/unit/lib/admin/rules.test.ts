// A-16 Song-making rules (#2094): the bulk re-make row read off the preview.
import { expect, test } from 'bun:test';
import { bulkRow, canTakeRemakes } from '$lib/admin/rules';
import { t } from '$lib/copy/en-admin';

const b = t.admin.rules.bulk;
const model = (id: string, label: string) => ({ id, label, downloaded: true, rank: 10 });

test('A-16 §7: one old model names it, and the re-make sends it', () => {
	expect(bulkRow([{ oldModel: model('htdemucs', 'HT-Demucs'), count: 15 }])).toEqual({
		label: b.row(15, 'HT-Demucs'),
		count: 15,
		stemsModel: 'htdemucs',
		models: []
	});
});

test('A-16 §4, §7: several old models read "older models" with the total, the confirm lists each (#4900), and the re-make sends null', () => {
	const groups = [
		{ oldModel: model('htdemucs', 'HT-Demucs'), count: 9 },
		{ oldModel: model('mdx', 'MDX'), count: 1 }
	];
	expect(bulkRow(groups)).toEqual({
		label: b.rowMany(10),
		count: 10,
		stemsModel: null,
		models: ['HT-Demucs: 9 songs', 'MDX: 1 song']
	});
});

test('#4900: one song is "1 song", in the row, the confirm and its button', () => {
	expect(b.row(1, 'MDX')).toBe('Re-make 1 song made with MDX');
	expect(b.confirmTitle(1)).toBe('Re-make 1 song?');
	expect(b.yes(1)).toBe('Re-make 1 song');
	expect(b.done(1)).toBe('1 re-make queued');
});

test('A-16 §5: nothing to re-make is a count of 0; a failed preview has no count and the plain label', () => {
	expect(bulkRow([])).toEqual({ label: b.rowNone, count: 0, stemsModel: null, models: [] });
	expect(bulkRow(null)).toEqual({ label: b.rowNone, count: null, stemsModel: null, models: [] });
});

test('A-16 §5: the confirm says "No worker can take them now" unless an online worker can separate', () => {
	const online = [{ status: 'idle' }];
	expect(canTakeRemakes(online, [])).toBe(true);
	// Online, but none does stems: the re-makes would sit On hold.
	expect(canTakeRemakes(online, ['stems'])).toBe(false);
	expect(canTakeRemakes(online, ['align'])).toBe(true);
	expect(canTakeRemakes([{ status: 'offline' }, { status: 'problem' }], [])).toBe(false);
	expect(canTakeRemakes([], [])).toBe(false);
});
