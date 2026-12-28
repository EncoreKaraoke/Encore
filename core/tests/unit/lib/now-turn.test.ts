// ENC-NGNOW-004 (#5906): which of your turn's states Now leads with, and the up-after state from `me.upAfter` (#6237).
import { expect, test } from 'bun:test';
import { nowTurnCard, nowTurnOf, upAfterLeft, UP_AFTER_SEC } from '$lib/client/now/now-turn';
import { t } from '$lib/copy';

const told = { afterTurnId: 't5' };
const t5 = { turnId: 't5' };

test("NG-037: told while t5 plays, you're next until its last seconds, then up after this", () => {
	expect(upAfterLeft(told, t5, 120)).toBeNull();
	expect(upAfterLeft(told, t5, UP_AFTER_SEC + 1)).toBeNull();
	expect(upAfterLeft(told, t5, UP_AFTER_SEC)).toBe(UP_AFTER_SEC);
	expect(upAfterLeft(told, t5, 12)).toBe(12);
	expect(upAfterLeft(told, t5, -1)).toBe(0);
});

test('whole seconds, rounded up: Now and the mini-player cut over on the same tick', () => {
	expect(upAfterLeft(told, t5, UP_AFTER_SEC + 0.4)).toBeNull();
	expect(upAfterLeft(told, t5, UP_AFTER_SEC - 0.4)).toBe(UP_AFTER_SEC);
	expect(upAfterLeft(told, t5, 11.2)).toBe(12);
});

test('the signal names the song it follows: another song on stage, or none, is no up-after', () => {
	expect(upAfterLeft(told, { turnId: 't6' }, 12)).toBeNull();
	expect(upAfterLeft(told, null, 12)).toBeNull();
	expect(upAfterLeft(null, t5, 12)).toBeNull();
	expect(upAfterLeft(undefined, t5, 12)).toBeNull();
});

test('#5899 test 7: up after this over next, and over a song still being made', () => {
	expect(nowTurnOf('next', 12)).toBe('upafter');
	expect(nowTurnOf('prep', 12)).toBe('upafter');
	expect(nowTurnOf('rest', 0)).toBe('upafter');
	expect(nowTurnOf('next', null)).toBe('next');
	expect(nowTurnCard('upafter')).toBe(true);
});

test('your own turn on stage wins over a stale signal', () => {
	for (const s of ['up', 'singing', 'failed'] as const) expect(nowTurnOf(s, 12)).toBe(s);
});

test('AT-NOW-08 and AT-NOW-10: next, getting ready, up, failed and after your song lead with your card', () => {
	for (const s of ['next', 'prep', 'up', 'failed', 'after'] as const) expect(nowTurnCard(s)).toBe(true);
	// Your song playing is the song on stage (NG-037 rule 4); at rest and out of the line, the song on stage leads.
	for (const s of ['rest', 'singing', 'out'] as const) expect(nowTurnCard(s)).toBe(false);
});

test("now.md's words for the turn lines", () => {
	const w = t.wide.turn;
	expect(w.upAfter).toBe("You're up after this");
	expect(w.endsIn('Zombie', '0:12')).toBe('Zombie ends in 0:12');
	expect(w.next('', '', 2)).toBe('~2 min');
	expect(w.startsSoon.trim()).toBe('starts in');
	expect(w.stillMaking).toBe('Still getting your song ready.');
});
