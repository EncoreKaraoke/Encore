// NEW-08: the page's one cheer stream, which buzzes each cheer, and the cheer buttons' press (`cheer-stream.svelte.ts`).
import type { Attachment } from 'svelte/attachments';
import { buzzCheer } from '$lib/client/turn/buzz.svelte';
import { party } from '$lib/party/store.svelte';
import { CheerStream, type CheerSend } from './cheer-stream.svelte';

/** One stream per page, so the mini-player's Clap and Now's Clap count one combo (as G-27 §4's one counter was). Each
 *  cheer is stamped with the song on stage as it is pressed (#6285). */
const page = new CheerStream(buzzCheer, () => party.now?.turnId ?? null);

export function useCheerStream(): CheerStream {
	return page;
}

/** The song the batch being sent was pressed for, or null outside a stream's send (#6285). */
export function cheerTarget(): string | null {
	return page.sendingFor;
}

let pressed = $state<HTMLElement | null>(null);

/** The cheer button last pressed. Two Claps can be on screen at once (the wide band's and the panel's), and they
 *  share the one combo, so only this one says the count (#6285). */
export function pressedCheer(): HTMLElement | null {
	return pressed;
}

/** The cheer button's press: pointer down streams until up, cancel or leave; a keyboard click (Enter or Space,
 *  `detail` 0) is one cheer; a long press is a hold, not the context menu. A disabled button gets no pointer events.
 *  Getters, read on the press: an attachment re-runs when what its call reads changes, and a re-run mid-hold would end
 *  the hold (Now's row rebuilds its buttons as the server's `recentCheers` arrive). */
export function holdToCheer(key: () => string, send: () => CheerSend): Attachment<HTMLElement> {
	return (node) => {
		const down = (e: PointerEvent) => {
			if (e.button !== 0) return;
			pressed = node;
			page.press(key(), send());
		};
		const up = () => page.release();
		const click = (e: MouseEvent) => {
			if (e.detail !== 0) return;
			pressed = node;
			page.cheer(key(), send());
		};
		const menu = (e: Event) => e.preventDefault();
		const ends = ['pointerup', 'pointercancel', 'pointerleave'] as const;
		node.addEventListener('pointerdown', down);
		for (const t of ends) node.addEventListener(t, up);
		node.addEventListener('click', click);
		node.addEventListener('contextmenu', menu);
		return () => {
			node.removeEventListener('pointerdown', down);
			for (const t of ends) node.removeEventListener(t, up);
			node.removeEventListener('click', click);
			node.removeEventListener('contextmenu', menu);
			if (pressed === node) pressed = null;
			page.release();
		};
	};
}
