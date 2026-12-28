// C-09's invite while Add a screen is open, for its sheet (PartyAddScreen) and Screens' in-row add (ENC-NGSET-005):
// it fetches the invite (D-41) once online and again as it expires, and a screen that wasn't there when it opened is
// the one that joined (§11). Made during a component's init, so its effects live and end with that component.
import { untrack } from 'svelte';
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import type { ScreenInvite } from '$lib/party/phone-view';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import { openLocked } from '$lib/client/host/locked.svelte';
import { baselineOf, joinBad, newScreenOf, refetchInMs, type Baseline } from './add-screen';

export class AddScreenInvite {
	invite = $state<ScreenInvite | null>(null);
	failed = $state(false);
	// The screens there when it opened, or at the last whole snapshot: any other is the one that joined (§11).
	#before = $state<Baseline | null>(null);
	#refetch: ReturnType<typeof setTimeout> | undefined;
	readonly joined = $derived(this.#before && party.room ? newScreenOf(this.#before.ids, party.room.screens) : null);
	readonly joinBad = $derived(joinBad(party.room?.checks ?? []));
	readonly admin = $derived(party.room?.boxAdmin?.firstName);

	/** `open`: Add a screen shows now (and isn't locked). */
	constructor(private readonly open: () => boolean) {
		// Each open starts fresh: a new set of screens to compare with, and a code fetched once online.
		$effect(() => {
			if (!this.open()) {
				clearTimeout(this.#refetch);
				return;
			}
			// Once the room is in: a cold load opens before the snapshot, whose screens aren't new, and a later snapshot
			// (a resync, another room) replaces the room rather than adding a screen (#3031).
			const room = party.room;
			const snapshots = party.snapshots;
			if (room)
				this.#before = baselineOf(
					untrack(() => this.#before),
					snapshots,
					untrack(() => room.screens)
				);
			// After a refusal it says so and waits for Try again: a room change doesn't post again (#5021).
			if (party.connection === 'online' && !this.invite && !this.failed) void this.fetch();
		});
		$effect(() => {
			if (this.open()) return;
			this.invite = null;
			this.failed = false;
			this.#before = null;
		});
		$effect(() => () => clearTimeout(this.#refetch));
	}

	readonly fetch = async (): Promise<void> => {
		const res = await api.post<ScreenInvite>('/api/room/screens/invite', {});
		if (!this.open()) return;
		if (!res.ok) {
			if (res.code === 'locked') openLocked('screens');
			// Each fetch is at the code's expiry (or before there is one), so the old code is dead: drop it for the error
			// and its Try again, not a QR no TV can use (#4938).
			this.invite = null;
			this.failed = true;
			return;
		}
		this.invite = res.data;
		this.failed = false;
		clearTimeout(this.#refetch);
		this.#refetch = setTimeout(() => void this.fetch(), refetchInMs(res.data, Date.now()));
	};

	/** D-14: Ask {admin} about a box phones can't reach. */
	readonly ask = async (): Promise<void> => {
		const res = await api.post('/api/room/checks/join/ask', {});
		// `stale`: the check is already ready, so there is nothing to ask about, not a failed save (#5036).
		if (!res.ok && res.code === 'stale') return void toast.info(t.toast.check.ready(t.room.check.join.name));
		if (!res.ok) return void toast.fail(t.state.couldntSave);
		toast.info(t.toast.check.asked(t.box.adminWho(this.admin), this.admin));
	};
}
