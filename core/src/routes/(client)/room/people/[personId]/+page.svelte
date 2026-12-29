<!-- C-11 Person (/room/people/{id}, ENC-NGSET-007 settings-person, -asked, -remove; AT-SET-20): one person in the room
  tonight, from D-20's people. In the line (their songs, with each one's place), then for anyone else the host's
  "Sam can" switches, Make host (asked in its row, with Undo) and Remove from the room (asked in its row, D-24, its
  toast's Undo brings them back). For yourself, C-01's Host row instead (kept, RoT §3.1.6). In RoomShell with the
  `people` control: locked or offline, the rows are off. Someone not in the room is S-03 on arrival (the server load);
  removed elsewhere meanwhile, the page goes to C-10. No sheet or alert (NG-069). See docs/FRONTEND.md#c-11-person. -->
<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { ord, t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import type { PersonView, TurnView } from '$lib/party/types';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { untrack } from 'svelte';
	import { GRANTABLE_CONTROLS, type GrantableControl } from '$lib/party/phone-view';
	import { cancelInvite, handOver, putGrants, withGrant } from '$lib/client/host/host-controls';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import { hostStateOf } from '$lib/client/drawer/controls';
	import { hostRowOf, locksOf } from '$lib/client/room/hub';
	import { liveHost } from '$lib/client/room/host-now.svelte';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { takeOutTurnsOf } from '$lib/client/room/people';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import SettingsPendingRow from '$lib/components/enc/settings/SettingsPendingRow.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';

	const k = t.room.person;
	const ask = t.confirm.inRow;
	const PEOPLE = '/room/people';
	const id = $derived(page.params.personId ?? '');
	const meId = $derived(party.me?.singerId);
	const live = $derived(party.personView(id));
	// Shown while a removal is on its way: the person has already left the store (§7 optimistic).
	let held = $state<PersonView | null>(null);
	const person = $derived(live ?? held);
	const me = $derived(id === meId);
	const host = $derived(party.room?.host ?? null);
	const iAmHost = $derived(!!meId && host?.by.singerId === meId);

	// In the line: their turns, as the singer or the partner, in the line's order; a row's place is where it stands in it.
	const turns = $derived(
		party.lineOrder
			.map((tid) => party.turnView(tid))
			.filter((v): v is TurnView => !!v && (v.singer.id === id || v.partner?.id === id))
	);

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
	// C-11's parity pair (`?state=confirm-rmguest`): Remove from the room asked in its row.
	pressOnLoad('confirm-rmguest', '[data-region="person-actions"] [data-confirm-row]', () => live);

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

	/** D-24: they and their turns leave at once; the toast's Undo brings both back. A refusal puts them back: `locked`
	 *  is C-24's, any other Couldn't save; one already gone goes to C-10. */
	async function remove(): Promise<void> {
		const who = live;
		if (!who) return;
		removing = true;
		held = who;
		const was = party.people.get(who.id);
		const putBack = takeOutTurnsOf(party, who.id);
		party.people.delete(who.id);
		const res = await api.post<{ undo: string }>(`/api/room/people/${encodeURIComponent(who.id)}/remove`);
		if (!res.ok) {
			held = null;
			removing = false;
			// Already gone (another phone removed them first): nothing to put back (#5121).
			if (res.code === 'not_found' || res.code === 'stale') return gone();
			putBack();
			if (was && !party.people.has(who.id)) party.people.set(who.id, was);
			if (res.code === 'locked') openLocked('people');
			else toast.fail(t.state.couldntSave);
			return;
		}
		toast.undo(
			k.toastRemoved(who.firstName),
			{ kind: 'person', id: who.id, undo: res.data.undo },
			{ tv: t.notice.person({ by: myName, name: who.firstName }) }
		);
		leave();
	}

	// D-02 Make host, asked in its row: "Asked Sam to host" with Undo, which takes the invite back. The server keeps one
	// invite, so asking Sam replaces one waiting for someone else.
	const invite = $derived(host?.invite?.to.singerId === id ? host.invite : null);
	let inviting = $state(false);
	async function makeHost(): Promise<void> {
		const who = live;
		if (inviting || !who) return;
		inviting = true;
		const sent = await handOver(who.id);
		inviting = false;
		if (sent === 'gone') return gone();
		if (!sent) toast.fail(t.state.couldntSave);
	}
	async function undoInvite(): Promise<void> {
		if (invite && !(await cancelInvite(invite.id))) toast.fail(t.state.couldntSave);
	}

	// #6222 "Sam can": the host lets this person through a lock on Skip, or Key and guide. Optimistic, as C-23's
	// switches: each tap sends the whole set built on the last one sent; a refusal throws, so the row rolls back and
	// says Couldn't save.
	const granted = $derived(host?.grants?.[id] ?? []);
	let sentGrants = $state<GrantableControl[] | null>(null);
	let grantSeq = 0;
	let grantsInFlight = 0;
	$effect(() => {
		void granted;
		untrack(() => {
			if (grantsInFlight === 0) sentGrants = null;
		});
	});
	async function setGrant(c: GrantableControl, on: boolean): Promise<void> {
		const mine = ++grantSeq;
		const next = withGrant(sentGrants ?? granted, c, on);
		sentGrants = next;
		grantsInFlight++;
		try {
			const saved = await putGrants(id, next);
			if (mine === grantSeq) sentGrants = saved;
		} catch (e) {
			if (mine === grantSeq) sentGrants = null;
			throw e;
		} finally {
			grantsInFlight--;
		}
	}
	const holds = (c: GrantableControl) => (sentGrants ?? granted).includes(c);
	// #6335: each row waits offline itself (S-01 §6), so the shell leaves the page enabled.
	const offline = $derived(party.connection !== 'online');
</script>

<RoomShell title={person?.name ?? ''} back={PEOPLE} control="people" screen="C-11" ownOffline>
	{#if person}
		<div class="person">
			{#if turns.length}
				<div data-region="person-line">
					<SettingsGroup title={t.search.row.inLine}>
						{#each turns as turn (turn.id)}
							{@const place = party.lineOrder.indexOf(turn.id) + 1}
							{@const sub = [turn.song.artist, place ? ord(place) : ''].filter(Boolean).join(SEP)}
							<div class="turn" data-turn={turn.id}>
								<SongArt song={turn.song} />
								<span class="tx">
									<span class="t1">{turn.song.title}</span>
									{#if sub}<span class="t2">{sub}</span>{/if}
								</span>
							</div>
						{/each}
					</SettingsGroup>
				</div>
			{/if}
			{#if me}
				<!-- C-01 §4's Host row, as the hub's (the prototype's hostRow): one row. -->
				<SettingsGroup flat>
					<SettingsRow
						label={hostRow.label}
						helper={hostRow.helper}
						icon={hostRow.icon === 'lock' ? Lock : Host}
						control={{ kind: 'navigate', href: resolve('/room/host'), onnavigate: onHostRow }}
					/>
				</SettingsGroup>
			{:else}
				{#if iAmHost}
					<div data-region="person-grants">
						<SettingsGroup title={k.can(person.firstName)}>
							{#each GRANTABLE_CONTROLS as c (c)}
								<SettingsRow
									label={t.host.control[c].label}
									offline={offline}
									control={{ kind: 'toggle', checked: holds(c), onchange: (v) => setGrant(c, v) }}
								/>
							{/each}
						</SettingsGroup>
					</div>
				{/if}
				<div data-region="person-actions">
					<SettingsGroup flat>
						{#if iAmHost && invite}
							<SettingsPendingRow
								label={ask.askedHost(person.firstName)}
								action={t.toast.undo}
								offline={offline}
								onaction={() => void undoInvite()}
							/>
						{:else if iAmHost}
							<SettingsRow label={k.makeHost} offline={offline} control={{ kind: 'action', onselect: makeHost }} />
						{/if}
						<SettingsConfirmRow
							label={k.remove}
							question={ask.remove(person.firstName).ask}
							keep={t.state.cancel}
							act={ask.remove(person.firstName).act}
							offline={offline}
							onconfirm={remove}
						/>
					</SettingsGroup>
				</div>
			{/if}
		</div>
	{/if}
</RoomShell>

<style>
	/* One column no wider than the page: an auto column would grow to the rows' min-content. */
	.person {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.turn {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.tx {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.t1 {
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
	}
	.t2 {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
