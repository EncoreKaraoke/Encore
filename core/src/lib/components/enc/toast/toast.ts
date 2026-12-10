// The one toast API (02 C9, C-TST-02, DL-00-17): undo / info / action / fail, one toast at a time. Built on
// $lib/ui/toast's lazy svelte-sonner, so a layout still loads its Toaster only when the first toast is wanted.
import type { Component } from 'svelte';
import { createSubscriber } from 'svelte/reactivity';
import { toast as sonner } from '$lib/ui/toast';
import { durations } from '$lib/design/tokens';
import EncToast from './EncToast.svelte';
import type { UndoOp } from './undo';
import { uuid } from '$lib/uuid';

export { setUndoSender, type UndoOp, type UndoResult, type UndoSender } from './undo';

// Deviation: `icon` is the icon component, as ConfirmProps.icon is; the enc icons have no name registry.
// `lead`: the message's first "·" item is bold, as H-08's "Late night in 1 min".
export type ToastOpts = { icon?: Component; tv?: string; durationMs?: number; lead?: boolean };

export type ToastKind = 'undo' | 'info' | 'action' | 'fail';
export interface ToastContent {
	kind: ToastKind;
	message: string;
	opts: ToastOpts;
	op?: UndoOp;
	label?: string;
	/** `false` keeps the toast up (H-08's Not yet offline). */
	onaction?: () => unknown;
	onretry?: () => void;
}

const MAX_MS = 120_000;

// The toast on screen now, so the toaster holds its place for that toast's whole life (S-05 §3, #2793).
// Its content and life too, for EncToaster to draw it while sonner's chunk can't load (offline on a first visit), and
// to read it out from its own regions. `failed` is the line an Undo that failed in place puts up (read as a failure).
type Live = { id: string; content: ToastContent; durationMs: number; failed?: string };
let live: Live | null = null;
const changed = new Set<() => void>();
const subscribe = createSubscriber((update) => {
	changed.add(update);
	return () => changed.delete(update);
});
const setLive = (next: Live | null) => {
	live = next;
	for (const update of changed) update();
};
// A line said for screen readers only once a toast's Undo worked and the toast has gone (G-21-AT-06, #5138). An object,
// so the same line twice in a row is read twice.
let said: { text: string } | null = null;
/** The toast's Undo worked: the toaster reads `text` out (polite), as the toast closes. */
export function sayUndone(text: string): void {
	said = { text };
	for (const update of changed) update();
}
/** The toast showing now, null when none; reactive in components and effects. */
export const liveToast = {
	get said(): { text: string } | null {
		subscribe();
		return said;
	},
	get id(): string | null {
		subscribe();
		return live?.id ?? null;
	},
	get current(): Live | null {
		subscribe();
		return live;
	}
};
// Only the toast that is live clears it: the one `show` dismisses ends after its successor began. Its hold goes with it.
function ended(t: { id: string | number }): void {
	if (t.id !== live?.id) return;
	setLive(null);
	held = null;
}

function show(content: ToastContent, durationMs = content.opts.durationMs ?? durations.toast): string {
	// One at a time (C-TST-01): the old one leaves the DOM, not just the view.
	sonner.dismiss();
	const id = uuid();
	const duration = Math.min(durationMs, MAX_MS);
	setLive({ id, content, durationMs: duration });
	held = null;
	put(id, content, duration);
	return id;
}

// The toast focus is inside (S-05 §5): its timer waits until focus leaves.
let held: string | null = null;

function put(id: string, content: ToastContent, durationMs: number): void {
	sonner.custom(EncToast, {
		id,
		duration: held === id ? Number.POSITIVE_INFINITY : durationMs,
		unstyled: true,
		componentProps: { id, content },
		onDismiss: ended,
		onAutoClose: ended
	});
}

/** Swaps a toast's content in place, e.g. to "Too late to undo", for `durationMs`. */
export function replace(id: string, content: ToastContent, durationMs: number): void {
	if (live?.id === id) setLive({ id, content, durationMs });
	put(id, content, durationMs);
}

/** S-05 §5 (#4987): focus inside the live toast holds its timer, as hover and a press do in sonner; focus leaving
 *  gives it its whole life again (sonner restarts an updated toast's timer). */
export function hold(id: string, on: boolean): void {
	if (live?.id !== id || (held === id) === on) return;
	held = on ? id : null;
	put(id, live.content, live.durationMs);
}

/** The live toast's Undo failed in place: the toaster reads `line` out as a failure (assertive). */
export function sayFailed(id: string, line: string): void {
	if (live?.id === id) setLive({ ...live, failed: line });
}

export const dismiss = (id: string): void => {
	ended({ id });
	sonner.dismiss(id);
};

/** #5150: a moment screen takes the phone over, so a word from the page before it goes; an Undo stays. */
export function dismissInfo(): void {
	if (live?.content.kind === 'info') dismiss(live.id);
}

export const toast = {
	undo(message: string, op: UndoOp, o: ToastOpts = {}): void {
		show({ kind: 'undo', message, opts: o, op });
	},
	info(message: string, o: ToastOpts = {}): void {
		show({ kind: 'info', message, opts: o });
	},
	/** Its id, for `dismiss` when what it asks is settled elsewhere (H-08's prompt). */
	action(message: string, o: ToastOpts & { label: string; onaction: () => unknown }): string {
		const { label, onaction, ...opts } = o;
		return show({ kind: 'action', message, opts, label, onaction });
	},
	fail(message: string, o: ToastOpts & { onretry?: () => void } = {}): void {
		const { onretry, ...opts } = o;
		show({ kind: 'fail', message, opts, onretry });
	}
};
