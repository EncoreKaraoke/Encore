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
		stemsModel: 'htdemucs'
	});
});

test('A-16 §7: several old models read "older models" with the total, and the re-make sends null (every one)', () => {
	const groups = [
		{ oldModel: model('htdemucs', 'HT-Demucs'), count: 9 },
		{ oldModel: model('mdx', 'MDX'), count: 3 }
	];
	expect(bulkRow(groups)).toEqual({ label: b.rowMany(12), count: 12, stemsModel: null });
});

test('A-16 §5: nothing to re-make is a count of 0; a failed preview has no count and the plain label', () => {
	expect(bulkRow([])).toEqual({ label: b.rowNone, count: 0, stemsModel: null });
	expect(bulkRow(null)).toEqual({ label: b.rowNone, count: null, stemsModel: null });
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
