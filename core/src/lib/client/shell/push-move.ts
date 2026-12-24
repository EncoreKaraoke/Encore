// ENC-NGF-003: a pushed page (EncPushPage) slides in from the right and the page under it moves motion.push.distance
// left; Back reverses it. Both are SvelteKit navigations, so Kit keeps the page under's scroll, and the move is a view
// transition over the navigation (the CSS is EncPushPage's). Reduce motion: a cross-fade. No API: a cut.
import { goto, onNavigate } from '$app/navigation';
import { motion } from '$lib/design/motion';
import { focusPageHeading } from '$lib/components/enc/page-heading';

// A caller passes a path it already resolved, as for history.svelte.ts's helpers.
/* eslint-disable svelte/no-navigation-without-resolve */

interface Opener {
	/** The URL the page was pushed over. */
	from: string;
	/** The pushed page's URL, so a re-rendered opener is found by its link. */
	to: string;
	el: HTMLElement | null;
}

/** The pages pushed in this visit, newest last. */
const openers: Opener[] = [];
let pushing = false;

/** Push the page at `href` over this one; the control with focus is its opener. */
export function pushPage(href: string): Promise<void> {
	const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	openers.push({ from: location.href, to: new URL(href, location.href).href, el });
	pushing = true;
	return goto(href);
}

/** The pushed page's back chevron. Opened cold, nothing of this visit is under it, so `home` takes its entry. */
export function backFromPush(home = '/'): void {
	if (openers.length) history.back();
	else void goto(home, { replaceState: true });
}

/** AT-F-04: Back lands on the control that opened the page: the same element, or its link if the page re-rendered. */
function focusOpener({ el, to }: Opener): void {
	const link = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => a.href === to);
	const target = el?.isConnected ? el : link;
	if (target) target.focus({ preventScroll: true });
	else focusPageHeading();
}

/** The pushed page's title takes focus (shell.md §6). */
function focusTitle(): void {
	const title = document.querySelector<HTMLElement>('[data-push-page] h1');
	if (title) title.focus({ preventScroll: true });
	else focusPageHeading();
}

/** Called once by the layout that hosts pushed pages. */
export function usePushMove(): void {
	onNavigate((nav) => {
		const top = openers.at(-1);
		const back = nav.type === 'popstate' && (nav.delta ?? 0) < 0 && !!top && nav.to?.url.href === top.from;
		const move = pushing ? 'in' : back ? 'out' : null;
		pushing = false;
		if (!move) return;
		if (move === 'out') openers.pop();
		const focus = () => (move === 'out' && top ? focusOpener(top) : focusTitle());
		void nav.complete.then(focus, () => {});
		if (!document.startViewTransition) return;
		const root = document.documentElement;
		return new Promise<void>((ready) => {
			root.dataset.pushMove = motion.reduced ? 'fade' : move;
			const vt = document.startViewTransition(async () => {
				ready();
				await nav.complete;
			});
			void vt.finished.finally(() => delete root.dataset.pushMove);
		});
	});
}
