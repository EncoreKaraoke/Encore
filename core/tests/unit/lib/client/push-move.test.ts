// ENC-NGF-003: which way a navigation moves (move.ts). The transition itself is the push component spec's.
import { describe, expect, test } from 'bun:test';
import { moveOf } from '$lib/client/shell/push/move';

const pushed = new Set(['/song/a']);

describe('moveOf', () => {
	test('a data-push link pushes its page in; any other link is no move', () => {
		expect(moveOf({ type: 'link', from: '/', to: '/song/a' }, '/song/a', new Set())).toBe('in');
		expect(moveOf({ type: 'link', from: '/', to: '/song/b' }, '/song/a', new Set())).toBeNull();
		expect(moveOf({ type: 'goto', from: '/', to: '/song/a' }, null, pushed)).toBeNull();
	});

	test('Back out of a pushed page moves out, Forward into one moves in', () => {
		expect(moveOf({ type: 'popstate', delta: -1, from: '/song/a', to: '/' }, null, pushed)).toBe('out');
		expect(moveOf({ type: 'popstate', delta: 1, from: '/', to: '/song/a' }, null, pushed)).toBe('in');
	});

	test('Back or Forward between pages nobody pushed is no move', () => {
		expect(moveOf({ type: 'popstate', delta: -1, from: '/you', to: '/' }, null, pushed)).toBeNull();
		expect(moveOf({ type: 'popstate', delta: 1, from: '/song/a', to: '/you' }, null, pushed)).toBeNull();
		expect(moveOf({ type: 'popstate', from: '/song/a', to: '/' }, '/', pushed)).toBeNull();
	});
});
