// THE TV'S OWN INPUT CHROME (#1655): the full-screen key and corner button, a copy's chip that sleeps, and the wake
// lock, out of /tv's page. Each `use…` registers its effect, so call it while the page sets up.
import { keepScreenAwake } from './wake-lock';

/**
 * `requestFullscreen()` needs TRANSIENT USER ACTIVATION in the TV's own document — a realtime message from a phone
 * carries none — so every caller is a real gesture ON the TV: the `f` key, the corner button, or the autoplay-recovery
 * tap as a free rider.
 */
export function toggleFullscreen(): void {
	if (typeof document === 'undefined' || !document.documentElement?.requestFullscreen) return;
	// Both promises can reject (a policy denial, no activation) — swallow rather than throw out of a handler.
	if (document.fullscreenElement) {
		document.exitFullscreen?.().catch(() => {});
	} else {
		document.documentElement.requestFullscreen().catch(() => {});
	}
}

const CONTROLS_IDLE_MS = 4000;

/**
 * The corner controls. Visible when the stage first appears, so the full-screen button is discoverable, then hidden
 * after CONTROLS_IDLE_MS: a wall must not carry permanent chrome. Any pointer or key shows them again, and `f` toggles
 * full screen.
 */
export function useCornerControls(): { readonly visible: boolean } {
	let visible = $state(true);
	$effect(() => {
		let hideTimer: ReturnType<typeof setTimeout> | undefined;
		const arm = () => {
			if (hideTimer) clearTimeout(hideTimer);
			hideTimer = setTimeout(() => (visible = false), CONTROLS_IDLE_MS);
		};
		const wake = () => {
			visible = true;
			arm();
		};
		const onKey = (e: KeyboardEvent) => {
			// A real keypress carries the activation `requestFullscreen()` needs. Modifier-free, so browser shortcuts stand.
			const t = e.target as HTMLElement | null;
			const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
			if (!typing && (e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
				toggleFullscreen();
			}
			wake();
		};
		// `capture` so the reveal sees the gesture even if something downstream stops propagation; never preventDefault.
		const opts: AddEventListenerOptions = { capture: true, passive: true };
		window.addEventListener('pointermove', wake, opts);
		window.addEventListener('pointerdown', wake, opts);
		window.addEventListener('keydown', onKey, opts);
		arm();
		return () => {
			if (hideTimer) clearTimeout(hideTimer);
			window.removeEventListener('pointermove', wake, opts);
			window.removeEventListener('pointerdown', wake, opts);
			window.removeEventListener('keydown', onKey, opts);
		};
	});
	return {
		get visible() {
			return visible;
		}
	};
}

// A copy's chip on the stage shows for a while after the screen opens and after a tap or a key, then gets out of the
// room's way (tenet 6).
const CHIP_OPEN_MS = 20_000;
const CHIP_WAKE_MS = 10_000;
// The press that wakes a sleeping chip must not also claim: a touch tap's click is hit-tested after the chip is back,
// and a double click's second half lands on it. Both ends are the events' own input times, not when a handler ran: a
// busy TV runs them late, and a quick double tap then claimed (#1225).
const CLAIM_AFTER_WAKE_MS = 500;

/**
 * A copy's chip: awake while `isCopy()` for CHIP_OPEN_MS after the screen opens and CHIP_WAKE_MS after a tap or a
 * key. `asleep()` is the page's whole rule (the lobby and attract keep the chip); `justWoke(e)` is true for a press
 * that came within CLAIM_AFTER_WAKE_MS of waking it.
 */
export function useChipWake(
	isCopy: () => boolean,
	asleep: () => boolean
): { readonly awake: boolean; justWoke: (e: MouseEvent) => boolean } {
	let awake = $state(true);
	let wokeAt = -Infinity;
	$effect(() => {
		if (!isCopy()) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const stayAwake = (ms: number) => {
			awake = true;
			clearTimeout(timer);
			timer = setTimeout(() => (awake = false), ms);
		};
		const wake = (e: Event) => {
			if (asleep()) wokeAt = e.timeStamp;
			stayAwake(CHIP_WAKE_MS);
		};
		const opts: AddEventListenerOptions = { capture: true, passive: true };
		stayAwake(CHIP_OPEN_MS);
		window.addEventListener('pointerdown', wake, opts);
		window.addEventListener('keydown', wake, opts);
		return () => {
			clearTimeout(timer);
			window.removeEventListener('pointerdown', wake, opts);
			window.removeEventListener('keydown', wake, opts);
		};
	});
	return {
		get awake() {
			return awake;
		},
		justWoke: (e) => e.timeStamp - wokeAt < CLAIM_AFTER_WAKE_MS
	};
}

/** KEEP THE TV AWAKE while `on()`, or the OS screensaver blanks the room mid-song; re-taken as it turns on again. */
export function useScreenAwake(on: () => boolean): void {
	$effect(() => {
		if (!on()) return;
		return keepScreenAwake();
	});
}
