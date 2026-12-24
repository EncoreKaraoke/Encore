// NEW-01 (ENC-NGBE-009): Now's cheers row, your last 4 different cheers, newest first, seeded with the built-ins.
import { expect, test } from 'bun:test';
import { cheerRow, ROW_MAX } from '$lib/client/cheer/cheer-row';

test('before your first cheer the row is the four built-ins, in the prototype’s order', () => {
	expect(ROW_MAX).toBe(4);
	expect(cheerRow()).toEqual([{ kind: 'clap' }, { kind: 'love' }, { kind: 'fire' }, { kind: 'star' }]);
});

test('AT-BE-10: an emoji you sent leads the row, and the seed fills the rest without repeats', () => {
	expect(cheerRow([{ kind: 'emoji', emoji: '🎉' }, { kind: 'love' }])).toEqual([
		{ kind: 'emoji', emoji: '🎉' },
		{ kind: 'love' },
		{ kind: 'clap' },
		{ kind: 'fire' }
	]);
});

test('four recents fill it; two emoji are two cheers; Again! shows once sent', () => {
	const recent = [
		{ kind: 'emoji', emoji: '🔥' },
		{ kind: 'again' },
		{ kind: 'emoji', emoji: '🎉' },
		{ kind: 'clap' }
	] as const;
	expect(cheerRow([...recent])).toEqual([...recent]);
});
