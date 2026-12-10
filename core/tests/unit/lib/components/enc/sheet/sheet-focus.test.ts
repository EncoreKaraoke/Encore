// S-06 §6 (#4989, #5157): where focus goes as a sheet closes: its opener, else its list's heading, else the page's.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { noteOpener, returnFocus } from '$lib/components/enc/sheet/sheet-focus';

const win = new Window({ url: 'http://localhost/' });
const doc = win.document as unknown as Document;
type G = Record<'document' | 'HTMLElement' | 'CSS', unknown>;
const g = globalThis as unknown as G;
const saved: Partial<G> = {};
const KEYS = ['document', 'HTMLElement', 'CSS'] as const;
beforeAll(() => {
	for (const k of KEYS) saved[k] = g[k];
	g.document = doc;
	g.HTMLElement = win.HTMLElement;
	g.CSS = { escape: (s: string) => s };
});
afterAll(() => {
	for (const k of KEYS) g[k] = saved[k];
	void win.happyDOM.close();
});

function page() {
	doc.body.innerHTML = `<main><h1>What'll you sing?</h1><section><h2>Songs</h2><ul><li id="a"><button>a</button></li></ul></section>
		<button id="pill">Now</button></main><div id="sheet"><h2 tabindex="-1">Now playing</h2><button>Pause</button></div>`;
	const $ = (s: string) => doc.querySelector(s) as HTMLElement;
	return { $, sheet: $('#sheet') };
}

test('opened from a control: focus goes back to it', () => {
	const { $, sheet } = page();
	$('#pill').focus();
	const o = noteOpener();
	$('#sheet button').focus();
	expect(returnFocus(o, sheet)).toBe(true);
	expect(doc.activeElement).toBe($('#pill'));
});

test('its row went while it was open: the list heading', () => {
	const { $, sheet } = page();
	$('#a button').focus();
	const o = noteOpener();
	$('#a').remove();
	expect(returnFocus(o, sheet)).toBe(true);
	expect(doc.activeElement?.textContent).toBe('Songs');
});

test('#5157: opened with nothing focused (a deep link): the page heading, not the body', () => {
	const { $, sheet } = page();
	(doc.activeElement as HTMLElement | null)?.blur();
	const o = noteOpener();
	expect(o.el).toBeNull();
	$('#sheet h2').focus();
	// Without scrolling: a tap that focused nothing (WebKit, the drawer's pull-up) leaves the reader where they were.
	const h1 = $('h1');
	const calls: unknown[] = [];
	const focus = h1.focus.bind(h1);
	h1.focus = (opts?: FocusOptions) => (calls.push(opts), focus(opts));
	expect(returnFocus(o, sheet)).toBe(true);
	expect(doc.activeElement?.textContent).toBe("What'll you sing?");
	expect(h1.getAttribute('tabindex')).toBe('-1');
	expect(calls).toEqual([{ preventScroll: true }]);
});

test('the page already moved focus somewhere of its own: it stays there', () => {
	const { $, sheet } = page();
	$('#a button').focus();
	const o = noteOpener();
	$('#a').remove();
	$('#pill').focus();
	expect(returnFocus(o, sheet)).toBe(true);
	expect(doc.activeElement).toBe($('#pill'));
});
