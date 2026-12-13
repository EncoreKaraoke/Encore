// #5465: the kit's Esc for a surface that is not a modal (C1b's side panel).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { escapeCloses } from '$lib/components/ui/escape';

const win = new Window({ url: 'http://localhost/' });
const doc = win.document as unknown as Document;
type G = Record<'document' | 'window', unknown>;
const g = globalThis as unknown as G;
const saved: Partial<G> = {};
beforeAll(() => {
	saved.document = g.document;
	saved.window = g.window;
	g.document = doc;
	g.window = win;
});
afterAll(() => {
	g.document = saved.document;
	g.window = saved.window;
	void win.happyDOM.close();
});

function press(key: string, handled = false): KeyboardEvent {
	const e = new win.KeyboardEvent('keydown', { key, cancelable: true }) as unknown as KeyboardEvent;
	if (handled) e.preventDefault();
	win.dispatchEvent(e as never);
	return e;
}

test('Esc closes the surface once per press while it is mounted, and not after', () => {
	let closed = 0;
	const detach = escapeCloses(() => closed++)(doc.body) as () => void;
	press('Enter');
	expect(closed).toBe(0);
	expect(press('Escape').defaultPrevented).toBe(true);
	expect(closed).toBe(1);
	detach();
	press('Escape');
	expect(closed).toBe(1);
});

test('a modal over it, or a key already handled, keeps it open', () => {
	let closed = 0;
	const detach = escapeCloses(() => closed++)(doc.body) as () => void;
	press('Escape', true);
	doc.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
	press('Escape');
	doc.body.innerHTML = '<div role="alertdialog"></div>';
	press('Escape');
	expect(closed).toBe(0);
	doc.body.innerHTML = '';
	detach();
});
