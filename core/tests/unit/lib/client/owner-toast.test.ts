// D-38 (01 §4.1, AR-39, QA-15): a room notice becomes a toast only on the phone whose turn it touched, and only for a
// remove or a skip by someone else.
import { expect, test } from 'bun:test';
import { ownerToastOf } from '$lib/client/notices/ownerToast';
import type { RoomNotice } from '$lib/contract/socket';

const AT = '2026-12-05T22:40:00.000Z';
const notice = (over: Partial<RoomNotice>): RoomNotice => ({
	key: 'notice.line',
	by: { singerId: 'alex' },
	at: AT,
	...over
});
const MINE = new Set(['t-mine', 't-duet']);

test("someone else's remove of your turn is 'removedYours'; their skip of your song is 'skippedYours'", () => {
	expect(ownerToastOf(notice({ what: 'remove', turnId: 't-mine' }), MINE, 'me')).toBe('removedYours');
	expect(ownerToastOf(notice({ key: 'notice.skip', turnId: 't-mine' }), MINE, 'me')).toBe('skippedYours');
	expect(ownerToastOf(notice({ key: 'notice.skipGap', what: 'solo', turnId: 't-mine' }), MINE, 'me')).toBe(
		'skippedGap'
	);
	// A duet turn is in both singers' sets, so both phones toast.
	expect(ownerToastOf(notice({ what: 'remove', turnId: 't-duet' }), MINE, 'me')).toBe('removedYours');
});

test('your own action, a turn that is not yours, or a notice with no turn: no toast', () => {
	expect(ownerToastOf(notice({ what: 'remove', turnId: 't-mine', by: { singerId: 'me' } }), MINE, 'me')).toBeNull();
	expect(ownerToastOf(notice({ what: 'remove', turnId: 't-other' }), MINE, 'me')).toBeNull();
	expect(ownerToastOf(notice({ what: 'remove' }), MINE, 'me')).toBeNull();
});

test('a move, Play next, pause, play or restart of your turn shows no toast: the pill says it', () => {
	for (const n of [
		notice({ what: 'move', turnId: 't-mine' }),
		notice({ what: 'play-next', turnId: 't-mine' }),
		notice({ key: 'notice.pause', turnId: 't-mine' }),
		notice({ key: 'notice.play', turnId: 't-mine' }),
		notice({ key: 'notice.restart', turnId: 't-mine' })
	])
		expect(ownerToastOf(n, MINE, 'me'), `${n.key} ${n.what ?? ''}`).toBeNull();
});
