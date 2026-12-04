// ENC-TVF-006 (TV-38, TVS-30, TVS-31, TVS-33): the new TV's focus rule against a DOM local to this file.
import { test, expect, afterAll } from 'bun:test';
import { Window } from 'happy-dom';
import { focusPlanOf, mountFocus } from '$lib/tv/focus';
import type { TvScreenId } from '$lib/tv/screen-of';

const win = new Window({ url: 'http://localhost/tv' });
const doc = win.document as unknown as Document;
afterAll(() => void win.happyDOM.close());

function scene(html: string) {
	doc.body.innerHTML = `<main data-scene>${html}</main>`;
	return doc.querySelector('main') as HTMLElement;
}
const press = (key: string) => {
	const e = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
	doc.dispatchEvent(e as unknown as Event);
	return e;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

test('TV-38(a): the first arrow or Enter with nothing focused focuses T-07’s button; Enter never moves a set focus', () => {
	const root = scene('<p>Tap for sound</p><button data-tv-primary>Tap for sound</button>');
	const off = mountFocus(doc, root, () => focusPlanOf('T-07'));
	expect(doc.activeElement).toBe(doc.body);
	press('ArrowDown');
	expect(doc.activeElement).toBe(root.querySelector('button'));
	press('Enter');
	expect(doc.activeElement).toBe(root.querySelector('button'));
	off();
});

test('TVS-33: on a screen with no control, arrows and Enter leave activeElement === body, and it has no focusables', () => {
	const screens: TvScreenId[] = ['T-01', 'T-02', 'T-03', 'T-04', 'T-05', 'T-08', 'T-13', 'T-15', 'T-16'];
	for (const id of screens) {
		const root = scene('<h1>Karaoke</h1><p data-tv-code>ABCD</p>');
		const off = mountFocus(doc, root, () => focusPlanOf(id));
		for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) press(k);
		expect(doc.activeElement, id).toBe(doc.body);
		expect(focusPlanOf(id).primary, id).toBeNull();
		expect(
			root.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])').length,
			id
		).toBe(0);
		off();
	}
});

test('TV-38(c), TVS-31: Back, Escape and media keys are never handled: no preventDefault, focus unchanged', () => {
	const root = scene('<button data-tv-primary>Tap for sound</button>');
	const off = mountFocus(doc, root, () => focusPlanOf('T-07'));
	for (const k of ['Escape', 'GoBack', 'BrowserBack', 'MediaPlayPause', 'MediaTrackNext']) {
		expect(press(k).defaultPrevented, k).toBe(false);
		expect(doc.activeElement, k).toBe(doc.body);
	}
	expect(press('ArrowUp').defaultPrevented).toBe(false);
	off();
});

test('TV-38(b): a focused control that leaves the scene hands focus to the fallback, body', async () => {
	const root = scene('<button data-tv-primary>Tap for sound</button>');
	const off = mountFocus(doc, root, () => focusPlanOf('T-07'));
	press('Enter');
	const button = root.querySelector('button')!;
	expect(doc.activeElement).toBe(button);
	button.remove();
	await settle();
	expect(doc.activeElement).toBe(doc.body);
	off();
});

test('the plan is read on each press, so it follows the screen', () => {
	const root = scene('<button data-tv-primary>Tap for sound</button>');
	let screen: TvScreenId = 'T-02';
	const off = mountFocus(doc, root, () => focusPlanOf(screen));
	press('ArrowDown');
	expect(doc.activeElement).toBe(doc.body);
	screen = 'T-07';
	press('ArrowDown');
	expect(doc.activeElement).toBe(root.querySelector('button'));
	off();
});

test('the scene is watched only while a control in it holds focus, so a screen with none costs no observer', async () => {
	const w = win as unknown as { MutationObserver: typeof MutationObserver };
	const Real = w.MutationObserver;
	let watching = 0;
	w.MutationObserver = class extends Real {
		observe(target: Node, o?: MutationObserverInit) {
			watching++;
			super.observe(target, o);
		}
		disconnect() {
			watching = 0;
			super.disconnect();
		}
	};
	try {
		const root = scene('<p>Karaoke</p><button data-tv-primary>Tap for sound</button>');
		const off = mountFocus(doc, root, () => focusPlanOf('T-02'));
		root.querySelector('p')!.textContent = 'Lobby';
		press('ArrowDown');
		expect(watching).toBe(0);
		off();
		const off2 = mountFocus(doc, root, () => focusPlanOf('T-07'));
		press('Enter');
		expect(watching).toBeGreaterThan(0);
		// Focus leaves to the body while the button stays: nothing left to watch.
		(doc.activeElement as HTMLElement).blur();
		expect(watching).toBe(0);
		off2();
	} finally {
		w.MutationObserver = Real;
	}
});

test('the teardown stops listening', () => {
	const root = scene('<button data-tv-primary>Tap for sound</button>');
	mountFocus(doc, root, () => focusPlanOf('T-07'))();
	press('ArrowDown');
	expect(doc.activeElement).toBe(doc.body);
});
