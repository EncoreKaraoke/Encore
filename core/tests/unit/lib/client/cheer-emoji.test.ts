// NEW-01: the Cheers picker's emoji and their search.
import { expect, test } from 'bun:test';
import { isCheerEmoji } from '$lib/contract';
import { PICKER_EMOJI, searchEmoji } from '$lib/client/cheer/emoji';

test('the prototype’s twelve, in its order, each one a cheer the server takes', () => {
	expect(PICKER_EMOJI.map((e) => e.emoji).join('')).toBe('🎉🔥😍👏🙌💃🎤⭐😂🥹💜🤘');
	expect(PICKER_EMOJI.every((e) => isCheerEmoji(e.emoji))).toBe(true);
});

test('search: empty shows all; a word prefix finds them; a typed emoji is offered; nothing else is', () => {
	expect(searchEmoji('  ')).toHaveLength(12);
	expect(searchEmoji('Hea')).toEqual(['😍', '💜']);
	expect(searchEmoji('mic')).toEqual(['🎤']);
	expect(searchEmoji('🦄')).toEqual(['🦄']);
	expect(searchEmoji('zzz')).toEqual([]);
	expect(searchEmoji('🦄🦄')).toEqual([]);
});
