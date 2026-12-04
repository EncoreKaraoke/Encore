// ENC-TVF-006 (04 §6 TV-37 to TV-40, SHARED §10 TVS-30 to TVS-33): the new TV's one focus rule, mounted once by
// TvApp on the scene. The TV is hands-off, so only T-07 has a control. The first arrow or Enter while nothing has
// focus focuses the screen's primary control, if it has one; a focused node that leaves the DOM hands focus to the
// screen's fallback. Back, Escape and media keys are never handled: no history.back(), no preventDefault() (ATV §7.4).
import type { TvScreenId } from './screen-of';

export interface FocusPlan {
	/** The screen's primary control, a selector inside the scene; null on a screen with none. */
	primary: string | null;
	fallback: 'body';
}

const NONE: FocusPlan = { primary: null, fallback: 'body' };

/** Each T- screen's plan (04 §6's table): only T-07 Tap for sound has a control, its one button. */
export function focusPlanOf(screen: TvScreenId | null): FocusPlan {
	return screen === 'T-07' ? { primary: '[data-tv-primary]', fallback: 'body' } : NONE;
}

const D_PAD = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']);

/** Mounts the rule on `scene` for the life of the page; `plan` is read on each press, so it follows the screen.
 *  Returns the teardown. */
export function mountFocus(doc: Document, scene: HTMLElement, plan: () => FocusPlan): () => void {
	const onKey = (e: KeyboardEvent) => {
		if (!D_PAD.has(e.key) || (doc.activeElement && doc.activeElement !== doc.body)) return;
		const primary = plan().primary;
		const target = primary ? scene.querySelector<HTMLElement>(primary) : null;
		target?.focus();
	};
	// TVS-30: the focused node left the scene, so focus goes to the fallback, never to whatever the browser picks.
	// The scene re-renders as the room changes, so it is watched only while a control in it holds focus: on every
	// screen but T-07 nothing ever does, and the rule costs one idle keydown listener.
	let focused: Element | null = null;
	const observer = new (doc.defaultView as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver(
		() => {
			if (!focused || focused.isConnected) return;
			release();
			(doc.activeElement as HTMLElement | null)?.blur?.();
		}
	);
	const release = () => {
		focused = null;
		observer.disconnect();
	};
	const onFocusIn = (e: FocusEvent) => {
		focused = e.target as Element;
		observer.observe(scene, { childList: true, subtree: true });
	};
	// Focus moved on while still in the page (not a removal): nothing to watch.
	const onFocusOut = (e: FocusEvent) => {
		if ((e.target as Element).isConnected) release();
	};
	doc.addEventListener('keydown', onKey);
	scene.addEventListener('focusin', onFocusIn);
	scene.addEventListener('focusout', onFocusOut);
	return () => {
		doc.removeEventListener('keydown', onKey);
		scene.removeEventListener('focusin', onFocusIn);
		scene.removeEventListener('focusout', onFocusOut);
		observer.disconnect();
	};
}
