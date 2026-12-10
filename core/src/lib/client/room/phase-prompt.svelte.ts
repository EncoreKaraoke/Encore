// H-08: the night's phase prompt, a toast on the one phone the server asks (D-22), a minute before the phase changes
// on its own. Not yet holds it; with no answer it switches between songs and this phone gets the Undo. The event
// comes on the socket (session.ts), and a reload rebuilds it from `me.phasePrompt` (AR-04). No route, no history.
import { page } from '$app/state';
import type { ServerFrame } from '$lib/contract/socket';
import type { Phase } from '$lib/contract/state';
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { api } from '$lib/party/api';
import { dismiss, replace, toast } from '$lib/components/enc/toast/toast';
import { openLocked } from '$lib/client/host/locked.svelte';
import Moon from '$lib/components/enc/icons/Moon.svelte';
import Flame from '$lib/components/enc/icons/Flame.svelte';
import Clock from '$lib/components/enc/icons/Clock.svelte';

type Ask = { to: Phase; switchesAt: string };
const asked = $state<{ ask: Ask | null }>({ ask: null });

/** The socket's `event phase.prompt`, to this phone only. */
export function phasePromptEvent(f: ServerFrame): boolean {
	if (f.t !== 'event' || f.e.kind !== 'phase.prompt') return false;
	asked.ask = { to: f.e.to, switchesAt: f.e.switchesAt };
	return true;
}

const iconOf = (to: Phase) => (to === 'late' ? Moon : Flame);
const nameOf = (p: Phase) => t.room.areas.phase(p);

/** EncShell's: shows the prompt on every screen but the moments (§1: /join, /ended, /removed; /turn has it on top). */
export function usePhasePrompt(): void {
	// The toast up now: which prompt, the phase it leaves, and whether the room has said it's pending yet.
	let shown: { key: string; id: string; to: Phase; from: Phase; switchesAt: string; seen: boolean } | null = null;
	const ask = $derived<Ask | null>(
		asked.ask ??
			(party.me?.phasePrompt ? { to: party.me.phasePrompt.to, switchesAt: party.me.phasePrompt.switchesAt } : null)
	);
	const away = $derived(/^\/(join|ended|removed)(\/|$)/.test(page.url.pathname));
	// Prompts answered or past: `me.phasePrompt` can still name one until the next snapshot, so it isn't shown again.
	const done = new Set<string>();
	const settle = (): void => {
		if (shown) done.add(shown.key);
		shown = null;
		asked.ask = null;
	};

	/** §5: offline, the toast stays with Not yet, says Reconnecting…, and nothing is sent or queued. */
	function tapNotYet(): boolean {
		if (party.connection === 'online') {
			void notYet();
			return true;
		}
		const s = shown;
		if (s) {
			const content = {
				kind: 'action' as const,
				message: t.nowbar.reconnecting,
				opts: { icon: iconOf(s.to), lead: true },
				label: t.toast.phase.notYet,
				onaction: tapNotYet
			};
			replace(s.id, content, Math.max(0, Date.parse(s.switchesAt) - Date.now()));
		}
		return false;
	}

	async function notYet(): Promise<void> {
		settle();
		const res = await api.post('/api/room/phase/pending/not-yet');
		if (res.ok) toast.info(t.toast.phase.held, { icon: Clock });
		else if (res.code === 'locked') openLocked('phases');
		else toast.fail(t.state.couldntSave);
	}

	$effect(() => {
		const a = ask;
		const room = party.room;
		if (!a || !room || away) return;
		const key = `${a.to}@${a.switchesAt}`;
		const ms = Date.parse(a.switchesAt) - Date.now();
		// Only the clock asks, and only in Auto: a pick held for the song's end is `pending` too, for its picker (D-22).
		if (room.phaseMode !== 'auto' || shown?.key === key || done.has(key) || ms <= 0 || room.phase === a.to) return;
		const id = toast.action(t.toast.phase.soon(nameOf(a.to)), {
			icon: iconOf(a.to),
			lead: true,
			label: t.toast.phase.notYet,
			durationMs: ms,
			onaction: tapNotYet
		});
		shown = { key, id, to: a.to, from: room.phase, switchesAt: a.switchesAt, seen: false };
	});

	// The switch, or the prompt settled elsewhere (another phone of yours, a new host, a phase picked on C-07).
	$effect(() => {
		// Read before `shown`, which is no state: these are what this effect follows.
		const phase = party.room?.phase;
		const pending = party.room?.phasePending;
		const mode = party.room?.phaseMode;
		const ended = !!party.room?.ended;
		// Asked of this person: the room's copy and `me`'s come in the same snapshot (DL-BLD-67).
		const mineAt = party.me?.phasePrompt?.switchesAt;
		const s = shown;
		if (!phase || !s) return;
		if (pending?.switchesAt === s.switchesAt) s.seen = true;
		// End now asks nothing more (#5087); a new host is asked in this phone's place (#5086).
		if (ended || (s.seen && pending && mineAt !== s.switchesAt)) {
			dismiss(s.id);
			settle();
			return;
		}
		if (phase === s.to) {
			// Picked by hand too, the prompt goes: its Not yet has nothing left to hold (#5085).
			dismiss(s.id);
			settle();
			// A phase picked by hand turns auto off, and C-07 has its own toast for it.
			if (mode === 'auto')
				toast.undo(
					t.toast.phase.switched(nameOf(s.to).toLowerCase()),
					{ kind: 'phase', phase: s.from },
					{
						icon: iconOf(s.to)
					}
				);
		} else if (phase !== s.from || mode !== 'auto' || (s.seen && !pending)) {
			dismiss(s.id);
			settle();
		}
	});
}
