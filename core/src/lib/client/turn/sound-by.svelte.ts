// G-26 §5 (DL-BLD-184, DL-OWN-25): someone else set the key or guide of my own song. The singer's (and a joined
// partner's) only signal, so it is never lost: "Theo set your key to −1" with Undo, wherever this phone is, and a change
// that lands while the page is hidden waits until it is visible again. Mounted by EncShell, as useDeckBump is.
import { party } from '$lib/party/store.svelte';
import { ops } from '$lib/client/shell/session';
import { t } from '$lib/copy';
import { toast } from '$lib/components/enc/toast/toast';
import { SOUND_UNDO_MS, extendRun, guideWord, soundChanges, type SoundRun, type SoundSeen } from './sound';

// This phone's own change shows (optimistic) before the server names it the setter, and a refusal puts the old value
// back: while one is in flight, the key or guide showing either value is its own. Kept no longer than a toast's life.
const own: Record<'key' | 'guide', { values: (number | null)[]; until: number } | null> = { key: null, guide: null };
/** The sheet's own key or guide just went out from this phone, `from` → `to`. */
export const sentOwnSound = (kind: 'key' | 'guide', from: number | null, to: number): void =>
	void (own[kind] = { values: [from, to], until: Date.now() + SOUND_UNDO_MS });
const isOwn = (kind: 'key' | 'guide', value: number | null): boolean => {
	const o = own[kind];
	return !!o && Date.now() < o.until && o.values.includes(value);
};

export function useSoundBy(): void {
	// Plain, not $state: what the last update showed, each kind's run (its Undo's value), and a toast held while hidden.
	let was: SoundSeen | null = null;
	const runs: Record<'key' | 'guide', SoundRun | null> = { key: null, guide: null };
	let held: (() => void) | null = null;

	function tell(kind: 'key' | 'guide', run: SoundRun): void {
		const show = () => {
			const n = party.now;
			// The song ended while the phone was face down: nothing to undo.
			if (!n || n.turnId !== run.turnId) return;
			const name = party.people.get(run.by)?.firstName ?? t.state.someone;
			const s = t.toast.sound;
			const message =
				kind === 'key' ? s.keyBy(name, t.turn.key.value(n.keyShift)) : s.guideBy(name, guideWord(n.guideLevel));
			const op =
				kind === 'key'
					? { op: 'play.key' as const, turnId: run.turnId, keyShift: run.before }
					: { op: 'play.guide' as const, turnId: run.turnId, level: run.before };
			const undo = () => {
				const on = party.now;
				if (on?.turnId === run.turnId) {
					sentOwnSound(kind, kind === 'key' ? on.keyShift : on.guideLevel, run.before);
					ops()?.run(op, {});
				}
				runs[kind] = null;
			};
			toast.undo(message, { kind: 'local', run: undo }, { durationMs: SOUND_UNDO_MS });
		};
		// One held toast, the latest; its 5 s start once the page is visible again.
		if (document.hidden) held = show;
		else show();
	}

	$effect(() => {
		const onVisible = () => {
			if (document.hidden || !held) return;
			const show = held;
			held = null;
			show();
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});

	$effect(() => {
		const n = party.now;
		const me = party.me?.singerId;
		const mine = !!n && !!me && (n.singer.singerId === me || n.partner?.singerId === me);
		const is: SoundSeen | null =
			n && mine
				? {
						turnId: n.turnId,
						key: n.keyShift,
						guide: n.guideLevel,
						keyBy: n.keyBy?.singerId ?? null,
						guideBy: n.guideBy?.singerId ?? null
					}
				: null;
		const at = Date.now();
		for (const kind of soundChanges(was, is, me ?? '', isOwn)) {
			const by = (kind === 'key' ? is!.keyBy : is!.guideBy)!;
			const before = kind === 'key' ? was!.key : (was!.guide ?? 0);
			runs[kind] = extendRun(runs[kind], is!.turnId, by, before, at);
			tell(kind, runs[kind]);
		}
		was = is;
	});
}
