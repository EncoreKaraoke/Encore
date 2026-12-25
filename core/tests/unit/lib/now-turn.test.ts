// ENC-NGNOW-004 (#5906): which of your turn's states Now leads with, and the up-after state from `me.upAfter` (#6237).
import { expect, test } from 'bun:test';
import { nowTurnCard, nowTurnOf } from '$lib/client/now/now-turn';
import { t } from '$lib/copy';

const told = { afterTurnId: 't5' };

test("#5899 test 7: told while t5 plays, you're up after this", () => {
	expect(nowTurnOf('next', told, 't5')).toBe('upafter');
	// A song still being made is passed over by the server, but a told phone never shows "Getting ready" over it.
	expect(nowTurnOf('prep', told, 't5')).toBe('upafter');
	expect(nowTurnOf('rest', told, 't5')).toBe('upafter');
	expect(nowTurnCard('upafter')).toBe(true);
});

test('the signal names the song it follows: another song on stage, or none, is the band shape', () => {
	expect(nowTurnOf('next', told, 't6')).toBe('next');
	expect(nowTurnOf('next', told, undefined)).toBe('next');
	expect(nowTurnOf('next', null, 't5')).toBe('next');
	expect(nowTurnOf('next', undefined, 't5')).toBe('next');
});

test('your own turn on stage wins over a stale signal', () => {
	for (const s of ['up', 'singing', 'failed'] as const) expect(nowTurnOf(s, told, 't5')).toBe(s);
});

test('AT-NOW-08 and AT-NOW-10: next, getting ready, up and failed lead with your card; the rest do not', () => {
	for (const s of ['next', 'prep', 'up', 'failed'] as const) expect(nowTurnCard(s)).toBe(true);
	for (const s of ['rest', 'singing', 'after', 'out'] as const) expect(nowTurnCard(s)).toBe(false);
});

test("now.md's words for the turn lines", () => {
	const w = t.wide.turn;
	expect(w.upAfter).toBe("You're up after this");
	expect(w.endsIn('Zombie', '0:12')).toBe('Zombie ends in 0:12');
	expect(w.next('', '', 2)).toBe('~2 min');
	expect(w.startsSoon.trim()).toBe('starts in');
	expect(w.stillMaking).toBe('Still getting your song ready.');
});
