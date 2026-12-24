// The Cheers picker's emoji (NEW-01, now.md `cheers`): the prototype's twelve, in its order, and their search. Pure.
import { isCheerEmoji } from '$lib/contract';

/** Each emoji with the words that find it. shortcut: these twelve only, no emoji dataset; an emoji typed or pasted
 *  into the search is offered too. Upgrade to a full set if guests ask for more. */
export const PICKER_EMOJI: readonly { emoji: string; words: string }[] = [
	{ emoji: '🎉', words: 'party popper tada celebrate' },
	{ emoji: '🔥', words: 'fire hot lit flame' },
	{ emoji: '😍', words: 'love heart eyes' },
	{ emoji: '👏', words: 'clap applause hands' },
	{ emoji: '🙌', words: 'raise hands hooray praise' },
	{ emoji: '💃', words: 'dance dancer' },
	{ emoji: '🎤', words: 'mic microphone sing karaoke' },
	{ emoji: '⭐', words: 'star' },
	{ emoji: '😂', words: 'laugh lol tears joy funny' },
	{ emoji: '🥹', words: 'moved touched tears' },
	{ emoji: '💜', words: 'purple heart love' },
	{ emoji: '🤘', words: 'rock horns metal' }
];

/** The emoji a search shows: every one for an empty query, those whose words start with one typed, or what was typed
 *  when that is itself one emoji. */
export function searchEmoji(query: string): string[] {
	const q = query.trim().toLowerCase();
	if (!q) return PICKER_EMOJI.map((e) => e.emoji);
	if (isCheerEmoji(q)) return [q];
	return PICKER_EMOJI.filter((e) => e.words.split(' ').some((w) => w.startsWith(q))).map((e) => e.emoji);
}
