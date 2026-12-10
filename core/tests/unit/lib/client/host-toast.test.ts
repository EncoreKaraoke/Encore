// #5309 (C-23 §8, C-24 §11, C-25 §8): every other phone hears the host change; whoever made it says nothing.
import { afterEach, expect, mock, test } from 'bun:test';
import type { RoomNotice } from '$lib/contract/socket';

const seen: string[] = [];
void mock.module('$lib/components/enc/toast/toast', () => ({
	toast: { info: (message: string) => void seen.push(message) }
}));
const { hostToast } = await import('$lib/client/host/lock-toasts');

afterEach(() => void (seen.length = 0));
const notice = (key: RoomNotice['key'], by = 'alex'): RoomNotice => ({ key, by: { singerId: by }, at: '' });
const nameOf = (id: string) => (id === 'sam' ? 'Sam' : 'Someone');

test('the others hear Stop being host, Take host and an accepted hand-over', () => {
	expect(hostToast(notice('notice.release'), 'me', nameOf)).toBe(true);
	expect(hostToast(notice('notice.host', 'sam'), 'me', nameOf)).toBe(true);
	expect(hostToast(notice('notice.hostNow', 'sam'), 'me', nameOf)).toBe(true);
	expect(seen).toEqual(['Room controls are open to everyone', 'Sam is the host', 'Sam is the host now']);
});

test('the phone that made the change says nothing; on Host controls the accepted toast is the page’s', () => {
	for (const key of ['notice.release', 'notice.host', 'notice.hostNow'] as const)
		expect(hostToast(notice(key, 'me'), 'me', nameOf), key).toBe(true);
	expect(hostToast(notice('notice.hostNow', 'sam'), 'me', nameOf, true)).toBe(true);
	expect(seen).toEqual([]);
	hostToast(notice('notice.release'), 'me', nameOf, true);
	expect(seen).toEqual(['Room controls are open to everyone']);
});

test('any other notice is left to the next handler', () => {
	expect(hostToast(notice('notice.open'), 'me', nameOf)).toBe(false);
	expect(hostToast(notice('notice.line'), 'me', nameOf)).toBe(false);
	expect(seen).toEqual([]);
});
