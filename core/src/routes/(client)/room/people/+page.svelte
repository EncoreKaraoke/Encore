<!-- C-10 People (/room/people): everyone in the room tonight, live from D-20's people (`person.upsert` / `.remove`,
  keyed by id): Here, you first, then by when each joined; Away, by how long their phone has been quiet, with its
  note. Each row is a C13 navigate row with the C7 chip (slot colour, name, "(you)", HOST) and opens C-11 at
  `/room/people/{id}`. Only you: the empty card with Show the join code. Nothing here writes, so under a lock (the
  C-24 plate) or offline the rows stay links (the shell's fieldset doesn't reach them) and C-11 is read-only. See docs/FRONTEND.md#c-10-people. -->
<script lang="ts">
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { PersonView } from '$lib/party/types';
	import { sinceTime } from '$lib/client/host/take-host';
	import { openAddScreen } from '$lib/client/shell/history.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import { groupPeople, helperOf } from '$lib/client/room/people';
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
	const groups = $derived(groupPeople(views, meId));
	const alone = $derived(groups.here.length <= 1 && groups.away.length === 0);

	// "phone quiet N min" moves on once a minute (§7).
	let now = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(id);
	});

	// §6: back from C-11, focus the row of the person opened, after the shell's own h1 focus in the same navigation.
	// Someone removed meanwhile has no row, so the Here heading takes it.
	let page: HTMLElement | null = $state(null);
	afterNavigate(({ from }) => {
		const id = from?.url.pathname.match(/^\/room\/people\/([^/]+)$/)?.[1];
		if (!id) return;
		void tick().then(() => {
			const row = page?.querySelector<HTMLElement>(`[data-person="${CSS.escape(decodeURIComponent(id))}"] a`);
			const here = page?.querySelector<HTMLElement>('[data-region="people-here"] .gh');
			if (!row) here?.setAttribute('tabindex', '-1');
			(row ?? here)?.focus();
		});
	});

	// C-11 §6 (QA-11): the page of someone removed is a finished moment, so Forward to it stays here.
	beforeNavigate((nav) => {
		const id = nav.type === 'popstate' ? nav.to?.params?.personId : undefined;
		if (id && nav.to?.route.id === '/(client)/room/people/[personId]' && !party.people.has(id)) nav.cancel();
	});
</script>

{#snippet row(p: PersonView)}
	{@const me = p.id === meId}
	<!-- A plain chip, as the prototype's: an away row's helper already says "Away" (#2839). -->
	{@const chip = { ...p, away: false, name: me ? k.you(p.name) : p.name }}
	<div data-person={p.id}>
		<SettingsRow
			label=""
			helper={helperOf(p, me, now, sinceTime)}
			control={{ kind: 'navigate', href: `/room/people/${encodeURIComponent(p.id)}` }}
		>
			{#snippet leading()}<SingerChip person={chip} size="md" showHost />{/snippet}
		</SettingsRow>
	</div>
{/snippet}

<!-- Nothing here writes, so the shell's fieldset never turns Show the join code off (C-09 opens offline and locked). -->
<RoomShell title={t.host.control.people.label} back="/room" control="people" screen="C-10" ownOffline ownLocked>
	<div class="people" bind:this={page}>
		{#if alone}
			<div class="empty" data-region="people-empty">
				<h3>{k.emptyTitle}</h3>
				<Button variant="quiet" block onclick={openAddScreen}><Qr aria-hidden="true" />{k.showCode}</Button>
			</div>
		{/if}
		<div data-region="people-here">
			<SettingsGroup title={k.here(groups.here.length)}>
				{#each groups.here as p (p.id)}{@render row(p)}{/each}
			</SettingsGroup>
		</div>
		{#if groups.away.length}
			<div data-region="people-away">
				<SettingsGroup title={k.away(groups.away.length)}>
					{#each groups.away as p (p.id)}{@render row(p)}{/each}
				</SettingsGroup>
			</div>
		{/if}
	</div>
</RoomShell>

<style>
	.people {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	/* No line between people, as the prototype's rows (its rows' own `border: 0` wins over the card's divider). */
	.people :global(.setcard > [data-person]) {
		border-top: 0;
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
	/* One column no wider than the card: an auto column grew to the button's longest word at 200 % (#5221). */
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
