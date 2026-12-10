// #4999 (G-07 §7, G-08 §5): a row that leaves a list while it holds focus hands it on, never to the page.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { focusLastRow, keepRowFocus } from '$lib/client/shell/focus';

const win = new Window({ url: 'http://localhost/browse/room' });
const doc = win.document as unknown as Document;
type G = Record<'document' | 'HTMLElement' | 'Node' | 'MutationObserver', unknown>;
const g = globalThis as unknown as G;
const saved: Partial<G> = {};
const KEYS = ['document', 'HTMLElement', 'Node', 'MutationObserver'] as const;
beforeAll(() => {
	for (const k of KEYS) saved[k] = g[k];
	g.document = doc;
	g.HTMLElement = win.HTMLElement;
	g.Node = win.Node;
	g.MutationObserver = win.MutationObserver;
});
afterAll(() => {
	for (const k of KEYS) g[k] = saved[k];
	void win.happyDOM.close();
});
const settle = () => new Promise((r) => setTimeout(r, 0));

function list(ids: string[]) {
	doc.body.innerHTML = `<main><h1 tabindex="-1">See all</h1><ul>${ids
		.map((id) => `<li id="${id}"><button>${id}</button><!----></li>`)
		.join('<!---->')}</ul></main>`;
	const ul = doc.querySelector('ul') as HTMLElement;
	return { ul, keep: keepRowFocus(ul), btn: (id: string) => doc.querySelector(`#${id} button`) as HTMLElement };
}

test('the focused row leaves: the next row takes focus, else the one before, else the heading', async () => {
	const { btn, keep } = list(['a', 'b', 'c']);
	btn('b').focus();
	doc.getElementById('b')!.remove();
	await settle();
	expect(doc.activeElement?.textContent).toBe('c');
	doc.getElementById('c')!.remove();
	await settle();
	expect(doc.activeElement?.textContent).toBe('a');
	doc.getElementById('a')!.remove();
	await settle();
	expect(doc.activeElement?.tagName).toBe('H1');
	keep.destroy();
});

test('another row leaving, or focus already moved on, changes nothing', async () => {
	const { btn, keep } = list(['a', 'b', 'c']);
	btn('a').focus();
	doc.getElementById('c')!.remove();
	await settle();
	expect(doc.activeElement?.textContent).toBe('a');
	keep.destroy();
});

test('a failed next page’s Try again: the last row takes focus, else the heading', () => {
	const { ul, keep } = list(['a', 'b', 'c']);
	focusLastRow(ul);
	expect(doc.activeElement?.textContent).toBe('c');
	ul.innerHTML = '';
	focusLastRow(ul);
	expect(doc.activeElement?.tagName).toBe('H1');
	keep.destroy();
});
