// C-25 §5 (#4941): the invitee's phone toasts a hand-over voided by its inviter leaving or stopping hosting, and stays
// quiet when the host took it back.
import { afterEach, expect, mock, test } from 'bun:test';
import type { ServerFrame } from '$lib/contract/socket';

const seen: string[] = [];
void mock.module('$lib/components/enc/toast/toast', () => ({
	toast: { info: (message: string) => void seen.push(message), action: () => {} }
}));
const { inviteAnswerToast } = await import('$lib/client/host/invite-answer');

afterEach(() => void (seen.length = 0));
const nameOf = (id: string) => (id === 'maya' ? 'Maya' : 'Someone');

test('a stale cancel toasts that the invite expired; the host taking it back toasts nothing', () => {
	const stale: ServerFrame = {
		t: 'event',
		e: { kind: 'host.invite-cancelled', id: 'i1', reason: 'stale', from: { singerId: 'maya' } }
	};
	inviteAnswerToast(stale, nameOf, () => {});
	expect(seen).toEqual(["Maya's host invite expired."]);
	seen.length = 0;
	inviteAnswerToast({ t: 'event', e: { kind: 'host.invite-cancelled', id: 'i2' } }, nameOf, () => {});
	expect(seen).toEqual([]);
});
