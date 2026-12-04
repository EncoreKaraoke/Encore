import '../party/svelte-module';
import { expect, test } from 'bun:test';
import { roomReactionOf, ROOM_REACTION_MS } from '$lib/party/derive';
import { pill, type PillInput } from '$lib/client/nowbar/pill';

// ENC-NOW-127 (G-27 §4, §11; 03 D-06): the room's reaction, the page's one cooldown, and reactions switched off.

const { useCheerCooldown } = await import('$lib/client/cheer/useCheerCooldown.svelte');

const T = Date.parse('2026-12-04T21:00:30Z');
const at = (secAgo: number) => new Date(T - secAgo * 1000).toISOString();
const burst = (kind: 'clap' | 'love' | 'fire' | 'star' | 'again', secAgo: number) => ({ kind, at: at(secAgo) });

test('G-27-AT-10: the most frequent kind in the last 10 s; older bursts and future stamps do not count', () => {
	expect(roomReactionOf([burst('clap', 9), burst('love', 8), burst('love', 2)], T)).toBe('love');
	// Two Claps 11 s ago are outside the window; the one Fire inside wins.
	expect(roomReactionOf([burst('clap', 11), burst('clap', 12), burst('fire', 1)], T)).toBe('fire');
	expect(roomReactionOf([burst('star', -5)], T)).toBeNull();
	expect(roomReactionOf([], T)).toBeNull();
	expect(ROOM_REACTION_MS).toBe(10_000);
});

test('G-27 §4: a tie goes to the kind heard most recently, so the pulse follows the room', () => {
	expect(roomReactionOf([burst('clap', 6), burst('star', 5), burst('star', 4), burst('clap', 1)], T)).toBe('clap');
	expect(roomReactionOf([burst('clap', 6), burst('star', 5), burst('clap', 4), burst('star', 1)], T)).toBe('star');
});

test('G-27 §4: the pill and the card share one cooldown per page', () => {
	const a = useCheerCooldown();
	expect(useCheerCooldown()).toBe(a);
});

test('G-27 §11: with the room’s reactions off the pill offers no Clap', () => {
	const now = {
		turnId: 't',
		singer: { firstName: 'Theo' },
		partner: null,
		song: { title: 'Valerie' },
		state: 'playing',
		durationSec: 200
	} as unknown as PillInput['now'];
	const base: PillInput = {
		now,
		me: { kind: 'browsing' },
		room: { started: true, toFix: 0 },
		paused: false,
		connection: 'online',
		tv: 'ok'
	};
	expect(pill(base).action).toBe('clap');
	expect(pill({ ...base, reactions: false }).action).toBeNull();
});
