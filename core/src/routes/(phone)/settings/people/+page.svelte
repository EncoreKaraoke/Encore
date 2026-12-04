<!-- THE PEOPLE PAGE (proposal 50): who is in the room, here and away. Anyone may remove someone away, the host anyone,
	with a sheet to confirm and a 10-second Undo. docs/FRONTEND.md#the-people-page -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import PageHeader from '$lib/ui/PageHeader.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/ui/toast';
	import { REMOVE_UNDO_MS, type RoomPerson } from '$lib/contract';

	type People = { here: RoomPerson[]; away: RoomPerson[] };
	let { data }: { data: People } = $props();

	let people = $state<People>(untrack(() => ({ here: data.here, away: data.away })));
	let asking = $state<RoomPerson | null>(null);
	let busy = $state(false);
	let dialog = $state<HTMLDialogElement | undefined>();

	// Polled, as the Screens page is: the host may be here without a socket.
	const POLL_MS = 2_000;
	// Each removal's Undo toast, by person, so one who comes back mid-hold takes it with them (#1614).
	const undoToasts: Record<string, string | number> = {};
	async function refresh() {
		const r = await fetch('/api/people').catch(() => null);
		if (!r?.ok) return;
		people = (await r.json()) as People;
		for (const p of [...people.here, ...people.away]) {
			if (p.id in undoToasts) toast.dismiss(undoToasts[p.id]);
			delete undoToasts[p.id];
		}
	}
	onMount(() => {
		const timer = setInterval(() => document.visibilityState === 'visible' && void refresh(), POLL_MS);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (asking) dialog?.showModal();
		else dialog?.close();
	});

	const songs = (n: number) => (n === 1 ? '1 song' : `${n} songs`);
	// shim: legacy-adapter. D-24's endpoints; the new People screen replaces this page in its switch PR.
	const path = (p: RoomPerson, what: 'remove' | 'restore') => `/api/room/people/${encodeURIComponent(p.id)}/${what}`;

	async function remove() {
		const p = asking;
		if (!p || busy) return;
		busy = true;
		const r = await fetch(path(p, 'remove'), { method: 'POST' }).catch(() => null);
		const undo = r?.ok ? ((await r.json().catch(() => null)) as { data?: { undo?: string } } | null)?.data?.undo : null;
		busy = false;
		asking = null;
		if (!r?.ok) {
			// shim: legacy-adapter. A 403 is the `people` room control, locked by the room's host (D-02).
			toast.error(r?.status === 403 ? 'The host locked this.' : `Couldn't remove ${p.displayName}`, {
				duration: 4000
			});
			await refresh();
			return;
		}
		people = { here: people.here.filter((x) => x.id !== p.id), away: people.away.filter((x) => x.id !== p.id) };
		const shown = toast.success(`${p.displayName} removed`, {
			duration: REMOVE_UNDO_MS,
			onAutoClose: () => delete undoToasts[p.id],
			action: {
				label: 'Undo',
				onClick: async () => {
					delete undoToasts[p.id];
					const u = await fetch(path(p, 'restore'), {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ undo })
					}).catch(() => null);
					if (!u?.ok) toast.error('Too late to undo', { duration: 4000 });
					await refresh();
				}
			}
		});
		undoToasts[p.id] = shown;
	}
</script>

<svelte:head><title>People · Settings · Encore</title></svelte:head>

{#snippet row(p: RoomPerson)}
	<li class="row">
		<span class="dot" style="--singer:{p.color};" aria-hidden="true">{[...p.displayName.trim()][0] ?? '?'}</span>
		<span class="name">{p.displayName}</span>
		{#if p.songs}<span class="chip">{songs(p.songs)}</span>{/if}
		{#if p.canRemove}
			<button class="x" aria-label="Remove {p.displayName}" onclick={() => (asking = p)}><Icon name="close" /></button>
		{/if}
	</li>
{/snippet}

<div class="people-page">
	<PageHeader title="People" icon="users" back={{ href: '/settings', label: 'Back' }} />
	<main>
		<h2 class="group">Here</h2>
		<ul aria-label="Here">
			{#each people.here as p (p.id)}{@render row(p)}{/each}
		</ul>
		{#if people.away.length}
			<h2 class="group">Away</h2>
			<ul aria-label="Away">
				{#each people.away as p (p.id)}{@render row(p)}{/each}
			</ul>
		{/if}
	</main>
</div>

<dialog
	class="sheet"
	aria-labelledby="remove-title"
	bind:this={dialog}
	oncancel={(e) => (e.preventDefault(), (asking = null))}
	onclick={(e) => e.target === dialog && (asking = null)}
>
	{#if asking}
		<h2 id="remove-title">Remove {asking.displayName}?</h2>
		<div class="row plain">
			<span class="dot" style="--singer:{asking.color};" aria-hidden="true"
				>{[...asking.displayName.trim()][0] ?? '?'}</span
			>
			<span class="name">{asking.displayName}</span>
			{#if asking.songs}<span class="chip">{songs(asking.songs)}</span>{/if}
		</div>
		<div class="two">
			<Button variant="secondary" size="block" onclick={() => (asking = null)}>Cancel</Button>
			<Button variant="destructive" size="block" disabled={busy} onclick={remove}>Remove</Button>
		</div>
	{/if}
</dialog>

<style>
	/* The settings scopes' page shell (`SettingsScope`), so moving between them shifts nothing (#1654). */
	main {
		padding: var(--space-md) var(--space-2xl) calc(var(--dock-h, 0px) + 28px);
		max-width: var(--measure-prose);
	}
	.group {
		margin: var(--space-lg) 0 var(--space-2xs);
		color: var(--role-ink-dim);
		font-size: var(--ph-text-sm);
		font-weight: 400;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-md);
		min-height: 52px;
		border-bottom: 1px solid var(--role-rule);
	}
	.row.plain {
		border: 0;
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.dot {
		display: grid;
		place-items: center;
		flex: none;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--singer);
		color: var(--role-ground);
		font-weight: 800;
		font-size: var(--ph-text-xs);
		text-transform: uppercase;
	}
	.chip {
		padding: 3px 8px;
		border-radius: var(--radius-pill);
		background: var(--card2);
		color: var(--role-ink-dim);
		font-size: var(--ph-text-xs);
		white-space: nowrap;
	}
	.x {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--tap);
		height: var(--tap);
		padding: 0;
		border: 1.5px solid var(--control-line);
		border-radius: 50%;
		background: none;
		color: var(--role-ink-dim);
	}
	/* A bottom sheet, as the Cheer sheet: the browser's modal dialog, standing on the dock. */
	.sheet {
		position: fixed;
		inset: auto 0 var(--dock-h, 0px);
		width: 100%;
		max-width: var(--measure-prose);
		margin: 0 auto;
		box-sizing: border-box;
		padding: var(--space-lg) var(--space-2xl) calc(var(--space-2xl) + env(safe-area-inset-bottom, 0px));
		border: 0;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		background: var(--card);
		color: var(--ink);
	}
	.sheet::backdrop {
		background: var(--scrim-strong);
	}
	.sheet h2 {
		margin: 0 0 var(--space-xs);
		font-size: var(--ph-text-lg);
		font-weight: 500;
	}
	.two {
		display: flex;
		gap: var(--space-md);
		margin-top: var(--space-md);
	}
	.two > :global(*) {
		flex: 1;
	}
	@media (prefers-reduced-motion: no-preference) {
		.sheet[open] {
			animation: sheet-up var(--motion-base) ease-out;
		}
	}
	@keyframes sheet-up {
		from {
			opacity: 0;
			transform: translateY(16px);
		}
	}
</style>
