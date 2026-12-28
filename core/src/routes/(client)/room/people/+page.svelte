<!-- C-10 Everyone (/room/people, ENC-NGSET-007 settings-people): everyone in the room tonight, live from D-20's
  people (`person.upsert` / `.remove`, keyed by id), in one list: the host, you, then by when each joined, and anyone
  away last. Each row is a navigate row with the C7 chip (slot colour, name, "(you)") over "Host", "Away 12 min" or
  "2 in line", and opens C-11 at `/room/people/{id}`. Only you: the empty card with Show the join code (kept, RoT
  §3.1.6), which pushes Screens with Add a screen open in its row (ENC-NGSET-090). Nothing here writes, so under a
  lock (the C-24 plate) or offline the rows stay links. See docs/FRONTEND.md#c-10-people. -->
<script lang="ts">
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { PersonView } from '$lib/party/types';
	import { openAddScreen } from '$lib/client/shell/history.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import { everyoneOf, inLineOf, lineOf } from '$lib/client/room/people';
	import { Button } from '$lib/components/ui/button';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';

	const k = t.room.people;
	const meId = $derived(party.me?.singerId ?? null);
	const views = $derived(
		[...party.people.keys()].map((id) => party.personView(id)).filter((p): p is PersonView => p !== null)
	);
	const everyone = $derived(everyoneOf(views, meId));
	const alone = $derived(everyone.length <= 1);
	// With Screens locked, Show the join code says who locked it here (C-24's toast) and opens nothing.
	const showCode = () => (party.me?.capabilities.screens === 'locked' ? openLocked('screens') : openAddScreen());

	// "Away 12 min" moves on once a minute (§7).
	let now = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(id);
	});

	// §6: back from C-11, focus the row of the person opened, after the shell's own h1 focus in the same navigation.
	// Someone removed meanwhile has no row, so the shell's h1 keeps it.
	let page: HTMLElement | null = $state(null);
	afterNavigate(({ from }) => {
		const id = from?.url.pathname.match(/^\/room\/people\/([^/]+)$/)?.[1];
		if (!id) return;
		void tick().then(() =>
			page?.querySelector<HTMLElement>(`[data-person="${CSS.escape(decodeURIComponent(id))}"] a`)?.focus()
		);
	});

	// C-11 §6 (QA-11): the page of someone removed is a finished moment, so Forward to it stays here.
	beforeNavigate((nav) => {
		const id = nav.type === 'popstate' ? nav.to?.params?.personId : undefined;
		if (id && nav.to?.route.id === '/(client)/room/people/[personId]' && !party.people.has(id)) nav.cancel();
	});
</script>

<!-- Nothing here writes, so the shell's fieldset never turns Show the join code off (it says why when it can't open). -->
<RoomShell title={t.line.everyone} back="/room" control="people" screen="C-10" ownOffline ownLocked>
	<div class="people" bind:this={page}>
		{#if alone}
			<div class="empty" data-region="people-empty">
				<h3>{k.emptyTitle}</h3>
				<Button variant="quiet" block onclick={showCode}><Qr aria-hidden="true" />{k.showCode}</Button>
			</div>
		{/if}
		<div data-region="people-everyone">
			<SettingsGroup flat>
				{#each everyone as p (p.id)}
					<!-- A plain chip, as the mock's: the second line already says Host or Away (#2839). -->
					{@const chip = { ...p, away: false, isHost: false, name: p.id === meId ? k.you(p.name) : p.name }}
					<div data-person={p.id}>
						<SettingsRow
							label=""
							helper={lineOf(p, inLineOf(party, p.id), now)}
							control={{ kind: 'navigate', href: `/room/people/${encodeURIComponent(p.id)}` }}
						>
							{#snippet leading()}<SingerChip person={chip} size="md" />{/snippet}
						</SettingsRow>
					</div>
				{/each}
			</SettingsGroup>
		</div>
	</div>
</RoomShell>

<style>
	.people {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	/* AT-10 (#4235): the label's track never grows past the row and the chip's name wraps, so a long name stays whole
	   and clear of the chevron (it ran under it at 320). Never cut: a cut name reads as someone else. */
	.people :global([data-person] .tx) {
		grid-template-columns: minmax(0, 1fr);
	}
	.people :global([data-person] .chip .name) {
		white-space: normal;
	}
	/* The prototype's `.empty`: a sunken card with a hairline, its heading at the title size. */
	/* One column no wider than the card: an auto column grows to the button's longest word (#5221). */
	.empty {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.empty h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
</style>
