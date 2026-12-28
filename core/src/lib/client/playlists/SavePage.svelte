<!-- ENC-NGSR-004 Save to a playlist on the phone (search.md `save`, `save-new`; G-15's logic, SaveState): a page the
  song menu pushes. The song heads it; each of your lists is a flat row, name over count, with a switch that saves at
  once and toasts with Undo (D-08). + New playlist opens the name field in place, and Create and save makes the list
  with the song in it; offline it dims with the reason, as a list needs a server id (AR-23c). Back goes where it came
  from; on a cold load, to the song's page. Saving never puts the song in the line. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { songName } from '$lib/client/song/detail';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import SongPushHead from '$lib/client/song/SongPushHead.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { tapReasonSoon } from '$lib/components/enc/disclosure/tap-offline';
	import { NAME_MAX, nameOf } from './name';
	import { SaveState } from './save-state.svelte';

	let { id }: { id: string } = $props();
	const s = t.playlist.save;
	// The route mounts the page afresh for each song.
	// svelte-ignore state_referenced_locally
	const saved = new SaveState(id);
	const lists = $derived(saved.lists);
	const online = $derived(saved.online);

	let fetched = $state<{ title: string; artist: string } | null>(null);
	// svelte-ignore state_referenced_locally
	if (!party.songs.get(id)) void songName(id).then((n) => (fetched = n));
	const known = $derived(party.songs.get(id));
	const song = $derived(known ? { title: known.title, artist: known.artist } : fetched);

	let making = $state(false);
	let name = $state('');
	let empty = $state(false);
	let creating = $state(false);
	let field = $state<HTMLInputElement | null>(null);

	async function open(): Promise<void> {
		making = true;
		await tick();
		field?.focus();
	}
	async function create(): Promise<void> {
		if (creating || !online) return;
		const sent = nameOf(name);
		if (!sent) {
			empty = true;
			return field?.focus();
		}
		creating = true;
		const ok = await saved.create(sent, song?.title ?? '');
		creating = false;
		if (!ok) return field?.focus();
		name = '';
		making = false;
	}
</script>

<EncPushPage title={song?.title ?? t.song.saveTo} parent={resolve('/(client)/search/song/[mediaId]', { mediaId: id })}>
	{#snippet header()}<SongPushHead song={song} fallback={t.song.saveTo} />{/snippet}
	<div class="body" data-screen="G-15" data-region="save-page">
		<Loading
			pending={(lists === null && !saved.failed) || (lists?.length === 0 && !song)}
			label={t.state.loading.generic}
			shape="rows"
			count={3}
		>
			{#if lists === null}
				<div class="error" role="alert">
					<p>{t.playlist.list.loadFailed}</p>
					<span
						><Button variant="secondary" size="tap" onclick={() => void saved.load()}>{t.state.tryAgain}</Button></span
					>
				</div>
			{:else if lists.length}
				<div role="group" aria-label={t.playlist.list.title} data-region="lists">
					<SettingsGroup flat>
						{#each lists as pl (pl.id)}
							<SettingsRow
								label={pl.name}
								helper={t.playlist.count(pl.count)}
								draft
								control={{
									kind: 'toggle',
									checked: !!pl.containsItemId,
									onchange: () => saved.toggle(pl)
								}}
							/>
						{/each}
					</SettingsGroup>
				</div>
			{:else}
				<div class="empty" data-region="lists">
					<h2>{t.playlist.list.emptyTitle}</h2>
					<p>{s.emptyBody(song?.title ?? '')}</p>
				</div>
			{/if}
		</Loading>
		{#if making}
			<form
				class="make"
				novalidate
				data-region="new-playlist"
				onsubmit={(e) => {
					e.preventDefault();
					void create();
				}}
			>
				<input
					bind:this={field}
					bind:value={name}
					aria-label={t.playlist.name.field}
					placeholder={t.playlist.name.field}
					maxlength={NAME_MAX}
					autocomplete="off"
					enterkeyhint="done"
					aria-invalid={empty || undefined}
					readonly={creating}
					oninput={() => (empty = false)}
				/>
				<Button type="submit" block loading={creating} loadingLabel={t.state.saving} offline={!online}
					>{t.playlist.name.createSave}</Button
				>
			</form>
		{:else}
			<button
				type="button"
				class="new"
				aria-disabled={!online || undefined}
				onclick={() => (online ? void open() : tapReasonSoon())}
				><Plus aria-hidden="true" />{t.playlist.list.new}</button
			>
		{/if}
	</div>
</EncPushPage>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
		min-width: 0;
	}
	/* + New playlist sits right under the last row's hairline, as the prototype's: the group's own end space goes, and
	   the row's tap height is the gap. */
	.body:has(.new) {
		gap: 0;
	}
	[data-region='lists'] :global(.setgrp) {
		margin-block-end: 0;
	}
	.make {
		margin-block-start: var(--enc-space-base);
		display: grid;
		gap: var(--enc-space-md);
	}
	/* The prototype's `.field`: the name on its own line, 56 high, 24 px semibold (≥ 16 px, so iOS doesn't zoom). */
	input {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		padding-inline: var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		font-size: var(--enc-font-size-phone-title);
	}
	input::placeholder {
		color: var(--enc-color-text-secondary);
	}
	input:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	input[aria-invalid='true'] {
		border-color: var(--enc-color-status-error-fg);
	}
	/* The prototype's `+ New playlist` text row: at the rows' inset, no plate; offline, dimmed (lean P3). */
	.new {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-body);
		text-align: start;
		cursor: pointer;
	}
	.new :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.new[aria-disabled='true'] {
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-md);
		text-align: center;
	}
	.empty h2,
	.empty p,
	.error p {
		margin: 0;
	}
	.empty h2 {
		font-size: var(--enc-font-size-phone-body);
	}
	.empty p,
	.error p {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.error p {
		margin-bottom: var(--enc-space-2xs);
	}
</style>
