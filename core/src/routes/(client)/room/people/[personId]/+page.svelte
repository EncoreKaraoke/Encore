<!-- C-11 Person (/room/people/{id}): one person in the room tonight, from D-20's people. The chip, About (Tonight,
  Songs tonight), then for anyone else Actions (the host's Make host, everyone's Remove from the room, D-24, with
  Undo), or for yourself C-01's Host row. In RoomShell with the `people` control: locked or offline, Remove is
  disabled. Someone not in the room is S-03 on arrival (the server load); removed elsewhere meanwhile, the page goes
  to C-10. See docs/FRONTEND.md#c-11-person. -->
<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import type { PersonView } from '$lib/party/types';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { handOver } from '$lib/client/host/host-controls';
	import { sinceTime } from '$lib/client/host/take-host';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import { hostStateOf } from '$lib/client/drawer/controls';
	import { hostRowOf, locksOf } from '$lib/client/room/hub';
	import { liveHost } from '$lib/client/room/host-now.svelte';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { tonightOf } from '$lib/client/room/people';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';

	const k = t.room.person;
	const PEOPLE = '/room/people';
	const id = $derived(page.params.personId ?? '');
	const meId = $derived(party.me?.singerId);
	const live = $derived(party.personView(id));
	// Shown while a removal is on its way: the person has already left the store (§7 optimistic).
	let held = $state<PersonView | null>(null);
	const person = $derived(live ?? held);
	const me = $derived(id === meId);
	const online = $derived(party.connection === 'online');
	const host = $derived(party.room?.host ?? null);
	const iAmHost = $derived(!!meId && host?.by.singerId === meId);

	let now = $state(Date.now());
	$effect(() => {
		const tick = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(tick);
	});
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	// The row reads the host as it stands now: a quiet host's locks lift at `opensAt` (#5018).
	const hostLive = liveHost();
	const who = $derived(hostStateOf(hostLive.current, meId, () => hostName));
	const hostRow = $derived(hostRowOf(who, locksOf(hostLive.current).length));
	// Host controls open `/room/host`; Take host and "{Name} is the host" open C-22 over the page, as on the hub.
	function onHostRow(e: MouseEvent): void {
		if (hostRow.mine) return;
		e.preventDefault();
		openSheet('', 'take-host');
	}
	const myName = $derived((meId && party.people.get(meId)?.firstName) || t.state.someone);
	// C-11's parity pair (`?state=confirm-rmguest`): Remove from the room's confirm, the actions' one confirm row.
	pressOnLoad('confirm-rmguest', '[data-region="person-actions"] button[aria-haspopup="dialog"]', () => live);

	// §6: leaving after a removal goes back to C-10 when that is the page before, else replaces this entry with it.
	let cameFrom: string | null = null;
	afterNavigate(({ from }) => (cameFrom = from?.url.pathname ?? null));
	function leave(): void {
		if (cameFrom === PEOPLE && hasAppEntryBefore()) history.back();
		else void goto(resolve(PEOPLE), { replaceState: true });
	}
	function gone(): void {
		toast.info(k.gone);
		void goto(resolve(PEOPLE), { replaceState: true });
	}

	// §7 Live: removed by someone else while open, the page goes to C-10.
	let removing = false;
	let seen = false;
	$effect(() => {
		if (live) seen = true;
		else if (seen && !removing) {
			seen = false;
			gone();
		}
	});

	/** D-24: they and their turns leave at once; the toast's Undo brings both back. A refusal puts them back and is
	 *  the confirm's to answer (C-24 for `locked`, Couldn't save), except one already gone, which goes to C-10. */
	async function remove(): Promise<void> {
		const who = live;
		if (!who) return;
		removing = true;
		held = who;
		const line = party.lineOrder;
		const was = party.people.get(who.id);
		party.lineOrder = line.filter((turn) => party.turns.get(turn)?.singer.singerId !== who.id);
		party.people.delete(who.id);
		const res = await api.post<{ undo: string }>(`/api/room/people/${encodeURIComponent(who.id)}/remove`);
		if (!res.ok) {
			held = null;
			removing = false;
			// Already gone (another phone removed them first): nothing to put back (#5121).
			if (res.code === 'not_found' || res.code === 'stale') return gone();
			party.lineOrder = line;
			if (was && !party.people.has(who.id)) party.people.set(who.id, was);
			throw { code: res.code };
		}
		toast.undo(
			k.toastRemoved(who.firstName),
			{ kind: 'person', id: who.id, undo: res.data.undo },
			{ tv: t.notice.person({ by: myName, name: who.firstName }) }
		);
		leave();
	}

	// D-02: the invite first, then C-23, where it waits and can be cancelled.
	let inviting = false;
	async function makeHost(e: MouseEvent): Promise<void> {
		e.preventDefault();
		const who = live;
		if (inviting || !who) return;
		inviting = true;
		const sent = await handOver(who.id);
		inviting = false;
		if (sent === 'gone') return gone();
		if (!sent) return void toast.fail(t.state.couldntSave);
		toast.info(t.toast.host.inviteSent(who.firstName));
		await goto(resolve('/room/host'));
	}
</script>

<RoomShell title={person?.name ?? ''} back={PEOPLE} control="people" screen="C-11">
	{#if person}
		<div class="person">
			<div class="chip" data-region="person-head">
				<!-- Not marked away: About's Tonight row already says "Away 12 min", so the chip would repeat it. -->
				<SingerChip
					person={{ ...person, away: false, ...(me ? { name: t.room.people.you(person.name) } : {}) }}
					size="lg"
					showHost
				/>
			</div>
			<SettingsGroup title={k.about}>
				<SettingsRow label={k.tonight} control={{ kind: 'info', value: tonightOf(person, me, now, sinceTime) }} />
				<SettingsRow label={k.songs} control={{ kind: 'info', value: String(person.sungTonight) }} />
			</SettingsGroup>
			{#if me}
				<!-- C-01 §4's Host row, as the hub's (the prototype's hostRow): one row. The lean row's Take host has no hint,
					 and no HOST badge: the name chip above already carries it. -->
				<SettingsGroup title={k.you}>
					<SettingsRow
						label={hostRow.label}
						helper={hostRow.helper}
						icon={hostRow.icon === 'lock' ? Lock : Host}
						control={{ kind: 'navigate', href: resolve('/room/host'), onnavigate: onHostRow }}
					/>
				</SettingsGroup>
			{:else}
				<div data-region="person-actions">
					<SettingsGroup title={k.actions}>
						{#if iAmHost}
							<SettingsRow
								label={k.makeHost}
								icon={Host}
								control={{ kind: 'navigate', href: resolve('/room/host'), onnavigate: (e) => void makeHost(e) }}
								disabledReason={host?.invite ? t.host.ctl.handWaiting : online ? undefined : t.state.conn.chip}
							/>
						{/if}
						<SettingsRow
							label={k.remove}
							icon={Close}
							control={{
								kind: 'destructive',
								confirm: {
									title: k.confirmTitle(person.firstName),
									body: k.confirmBody(person.firstName),
									confirmLabel: k.confirmYes,
									icon: Close,
									danger: true,
									offline: !online,
									locked: party.me?.capabilities.people === 'locked',
									onlocked: () => openLocked('people'),
									onconfirm: remove
								}
							}}
						/>
					</SettingsGroup>
				</div>
			{/if}
		</div>
	{/if}
</RoomShell>

<style>
	/* One column no wider than the page: an auto column grew to the rows' min-content at 200 % (C-11's Take host). */
	.person {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	/* The action rows keep their icon beside the text, which wraps (§3: nothing moves under at 320 × 130 %). */
	.person :global(:is(button, a).setr) {
		flex-wrap: nowrap;
	}
	.chip {
		overflow-wrap: anywhere;
	}
	/* The chip sits up under Back and the title (§3), in the split view too, as the prototype's `.mehead`. */
	.chip {
		margin-top: calc(var(--enc-space-md) * -1);
	}
	/* R2-31, lit means live: on a big screen the identity chip doesn't glow, as You's (G-29). */
	@media (width >= 64em) {
		.chip :global(.chip.lg) {
			box-shadow: none;
		}
	}
	/* 320 × 130 %: tighter gaps, and Tonight's value kept on its label's line (narrower insets, the label at its own
	   width, the value a size down) at body text's 17 px (#2867), so the Remove row is clear of the Now bar (AT-01).
	   360 at 130 % needs the same fold, so this stays at 22.5em and under. */
	@media (width <= 22.5em) {
		:global(html[data-text='130']) .person {
			gap: var(--enc-space-xs);
		}
		:global(html[data-text='130']) .person :global(.setr) {
			column-gap: var(--enc-space-xs);
			padding-inline: var(--enc-space-sm);
		}
		:global(html[data-text='130']) .person :global(.setr > .tx) {
			flex-basis: auto;
		}
		:global(html[data-text='130']) .person :global(.setr .val) {
			font-size: var(--enc-font-size-phone-small);
		}
		/* About's info rows tap nothing, so they drop the row's 64 px floor: with the tab bar under the Now bar (#2966),
		   that is what keeps the whole Remove row in view without scrolling (§10, AT-01). Tappable rows keep it. */
		:global(html[data-text='130']) .person :global(div.setr) {
			min-height: 0;
			padding-block: var(--enc-space-2xs);
		}
	}
</style>
