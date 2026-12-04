<!-- THE SCREENS PAGE (proposal 34): every /tv open in this room, the TV first. Anyone joined names a screen, makes one
	the TV, or removes one, unless the room's host locked screens (D-02). Its door is on the room scope. docs/FRONTEND.md#the-screens-page -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import SettingsScope from '$lib/ui/SettingsScope.svelte';
	import Spotlight from '$lib/ui/Spotlight.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { SETTINGS_SCOPES, type SettingsScope as SettingsScopeInfo } from '$lib/settings-scopes';
	import { driftChip, type ScreenRow } from '$lib/screens';
	import ScreenShowPicker from '$lib/ui/ScreenShowPicker.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { toast } from '$lib/ui/toast';
	import { DELETE_UNDO_MS, type TvShow } from '$lib/contract';
	import { invalidateAll } from '$app/navigation';
	import { legacyScreenRequest, type LegacyScreenAction } from '$lib/ws/legacy-adapter';

	let { data }: { data: { canAct: boolean; screens: ScreenRow[]; midSong: boolean; tvAddress: string; tvQr: string } } =
		$props();
	let adding = $state(false);

	const scope: SettingsScopeInfo = {
		label: 'Screens',
		blastRadius: 'Every screen open in this room',
		chip: { icon: 'users', text: 'This room' },
		href: '/settings/screens'
	};
	// Seeded from the load, so the first paint already has the list and nothing below it moves.
	let screens = $state<ScreenRow[]>(untrack(() => data.screens));
	let midSong = $state(untrack(() => data.midSong));
	let renaming = $state<string | null>(null);
	let draft = $state('');
	let note = $state('');
	/** The screen an action is in flight for: its buttons wait, so a double tap sends one request. */
	let busy = $state<string | null>(null);

	// Polled rather than pushed: a socket never carries the host (docs/SERVER.md#the-host-key), and drift is a few
	// seconds old at best anyway.
	const POLL_MS = 2_000;
	async function refresh() {
		// shim: legacy-adapter. D-41's GET answers `Screen[]`, which has no "Screen N" or new-arrival; the page's own
		// load keeps the old rows, so a poll re-runs it.
		await invalidateAll().catch(() => {});
		screens = data.screens;
		midSong = data.midSong;
	}
	onMount(() => {
		const timer = setInterval(() => document.visibilityState === 'visible' && void refresh(), POLL_MS);
		return () => clearInterval(timer);
	});

	async function act(action: LegacyScreenAction, screen: ScreenRow, name?: string, show?: TvShow) {
		if (busy) return;
		busy = screen.id;
		note = '';
		// A layout pick shows at once; the refresh below puts back what the server kept.
		if (show) screens = screens.map((s) => (s.id === screen.id ? { ...s, show } : s));
		// shim: legacy-adapter. D-28's routes; a refusal's reason is in `detail`.
		const { url, init } = legacyScreenRequest(action, screen.id, name, show);
		const r = await fetch(url, init).catch(() => null);
		// A remove that finds the screen gone has still done what was asked.
		const done = r?.ok || (action === 'remove' && r?.status === 404);
		if (!done) {
			const reason = r
				? ((await r.json().catch(() => ({}))) as { detail?: { reason?: string } }).detail?.reason
				: undefined;
			note =
				reason === 'mid-song'
					? `A song is on. To make ${screen.name} the TV now, tap Make this the TV on that screen.`
					: action === 'undo-remove'
						? 'Too late to undo.'
						: `That didn't work. ${screen.name} may have closed.`;
		} else if (action === 'remove') {
			// The server holds it for the Undo window, and leaves it off the list meanwhile.
			screens = screens.filter((s) => s.id !== screen.id);
			toast.success(`${screen.name} removed`, {
				duration: DELETE_UNDO_MS,
				action: { label: 'Undo', onClick: () => void act('undo-remove', screen) }
			});
		}
		if (action === 'rename') renaming = null;
		await refresh();
		busy = null;
	}
	function startRename(s: ScreenRow) {
		renaming = s.id;
		draft = s.name;
	}
</script>

{#snippet actions(s: ScreenRow)}
	<!-- The TV always shows the whole stage, so only a copy offers Words only. -->
	{#if !s.isTv}
		<ScreenShowPicker
			show={s.show}
			label="What {s.name} shows"
			disabled={busy === s.id}
			onpick={(show) => act('show', s, undefined, show)}
		/>
	{/if}
	{#if renaming === s.id}
		<form
			class="rename"
			onsubmit={(e) => {
				e.preventDefault();
				void act('rename', s, draft);
			}}
		>
			<Input
				aria-label="Name for {s.name}"
				bind:value={draft}
				maxlength={32}
				onkeydown={(e: KeyboardEvent) => e.key === 'Escape' && (renaming = null)}
			/>
			<Button type="submit" size="tap" disabled={!draft.trim() || busy === s.id}>Save</Button>
			<Button type="button" variant="ghost" size="tap" onclick={() => (renaming = null)}>Cancel</Button>
		</form>
	{:else}
		<div class="links">
			<!-- shim: legacy-adapter. The `screens` room control (D-02): offered unless the room's host locked it. While a
				song is on, a screen becomes the TV only when tapped there (proposal 34): locked here. -->
			{#if !s.isTv && s.canBeTv && data.canAct}
				<Button
					variant="ghost"
					size="tap"
					class="gap-2"
					disabled={midSong || busy === s.id}
					aria-label={midSong ? `Make ${s.name} the TV, locked while a song is on` : undefined}
					onclick={() => act('tv', s)}
				>
					{#if midSong}<Icon name="lock" />{/if}Make this the TV
				</Button>
			{/if}
			{#if data.canAct}
				<Button variant="ghost" size="tap" disabled={busy === s.id} onclick={() => startRename(s)}>Rename</Button>
			{/if}
			{#if s.canRemove && data.canAct}
				<Button variant="ghost" size="tap" disabled={busy === s.id} onclick={() => act('remove', s)}>Remove</Button>
			{/if}
		</div>
	{/if}
{/snippet}

<SettingsScope scope={scope} back={{ href: SETTINGS_SCOPES.room.href, label: 'Back' }}>
	{#each screens as s (s.id)}
		{#if s.isNew}
			<Spotlight title={s.name} meta="Just opened">{@render actions(s)}</Spotlight>
		{:else}
			<section class="row" aria-label={s.name}>
				<div class="top">
					<!-- The TV plays the sound; every other screen follows it, quietly. -->
					<span class="sound" role="img" aria-label={s.isTv ? 'Plays the sound' : 'Quiet'}>
						<Icon name={s.isTv ? 'volume' : 'muted'} />
					</span>
					<h2 class="name">{s.name}</h2>
					{#if s.isTv}
						<Badge variant="accent">TV</Badge>
					{:else if driftChip(s)}
						<Badge>{driftChip(s)}</Badge>
					{/if}
				</div>
				{@render actions(s)}
			</section>
		{/if}
	{/each}

	<!-- In the DOM while empty, so a screen reader is already listening when its first message arrives. -->
	<p class="note" role="status">{note}</p>
	<Button variant={screens.length ? 'secondary' : 'default'} size="block" class="gap-2" onclick={() => (adding = true)}>
		<Icon name="plus" />Add screen
	</Button>

	<AlertDialog.Root open={adding} onOpenChange={(open) => (adding = open)}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>Add screen</AlertDialog.Title>
				<AlertDialog.Description>
					<img class="qr" src={data.tvQr} alt="QR code for {data.tvAddress}" width="200" height="200" />
					<b class="addr">{data.tvAddress}</b>
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Action onclick={() => (adding = false)}>Done</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
</SettingsScope>

<style>
	.qr {
		display: block;
		margin: 0 auto var(--step-8);
		border-radius: var(--step-8);
	}
	.addr {
		display: block;
		text-align: center;
		color: var(--role-ink);
		overflow-wrap: anywhere;
	}
	.sound {
		display: grid;
		place-items: center;
		color: var(--role-ink-dim);
	}
	.row {
		padding: var(--space-lg) 0;
		border-top: 1px solid var(--role-rule);
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--step-8);
	}
	.name {
		flex: 1 1 auto;
		min-width: 0;
		font-size: var(--type-title);
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.links,
	.rename {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--step-4);
		margin-top: var(--step-4);
	}
	/* Less side padding than `size="tap"`, so three actions fit one line at 390, inside the Spotlight too. The height
	   stays 44 px, and every label is wider than 44 px. */
	.links :global(button) {
		padding-inline: var(--step-4);
	}
	.rename :global(input) {
		flex: 1 1 10rem;
		min-width: 0;
	}
	.note:empty {
		margin: 0;
	}
</style>
