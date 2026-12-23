// ENC-NGF-003 (next-gen shell.md, Pushed pages; AT-F-04, AT-F-05): a link marked `data-push` pushes its page. It slides
// in from the right while the page under it moves the push distance left; Back, the page's chevron or the browser's,
// reverses it. The tab bar and mini-player stay put: only the page moves (push.css). Reduce motion cross-fades. A View Transition over SvelteKit's navigation, as sheet-move.ts does; with no
// API, a cut. SvelteKit keeps the scroll of the page under; focus goes to the pushed page's title, and on the way back
// to the link that pushed it.
import { onMount, tick } from 'svelte';
import { afterNavigate, goto, onNavigate } from '$app/navigation';
import { motion } from '$lib/design/motion';
import { focusPageHeading } from '$lib/components/enc/page-heading';
import { moveOf, type Move } from './move';
import './push.css';

const key = (u: URL): string => u.pathname + u.search;
// shortcut: known for this document only, so after a reload Back from a pushed page is a plain cut; keep the set in
// sessionStorage if that shows. Back from a deep link (no app entry before it, so EncPushPage's `goto(parent)`) is a
// cut too, not the Back slide.
const pushed = new Set<string>();
let clicked: string | null = null;
let last: { move: Move; from: string } | null = null;
let moves = 0;

/** Push `href` from a control that isn't a `data-push` link: the mini-player's pill opens Now (ENC-NGNOW-001). */
export function pushTo(href: string): void {
	clicked = key(new URL(href, location.href));
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- `href` is a resolved path the caller passes
	void goto(href);
}

/** For the layout every pushed page sits in: once, so the transition and its focus follow every push and Back. */
export function usePushTransition(): void {
	onMount(() => {
		const onClick = (e: MouseEvent) => {
			const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-push][href]');
			clicked = a ? key(new URL(a.href)) : null;
		};
		document.addEventListener('click', onClick, true);
		return () => document.removeEventListener('click', onClick, true);
	});

	onNavigate((nav) => {
		if (!nav.from || !nav.to) return;
		const from = key(nav.from.url);
		const to = key(nav.to.url);
		const move = moveOf({ type: nav.type, delta: nav.delta, from, to }, clicked, pushed);
		clicked = null;
		last = move && { move, from };
		if (!move) return;
		if (move === 'in') pushed.add(to);
		if (!document.startViewTransition) return;
		const root = document.documentElement;
		// A Back during the push skips the push's transition: only the latest move clears the root's mark.
		const mine = ++moves;
		return new Promise<void>((ready) => {
			root.dataset.push = motion.reduced ? 'fade' : move;
			const vt = document.startViewTransition(async () => {
				ready();
				await nav.complete;
			});
			void vt.finished.finally(() => void (mine === moves && delete root.dataset.push));
		});
	});

	afterNavigate(() => {
		const done = last;
		last = null;
		if (!done) return;
		void tick().then(() => {
			if (done.move === 'in') return void focusPageHeading();
			const links = document.querySelectorAll<HTMLAnchorElement>('a[data-push][href]');
			const opener = [...links].find((a) => key(new URL(a.href)) === done.from);
			if (opener) opener.focus({ preventScroll: true });
			else focusPageHeading();
		});
	});
}
