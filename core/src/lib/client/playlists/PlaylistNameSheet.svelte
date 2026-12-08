<!-- G-14 New or rename playlist (D-08): a sheet on the page's own URL. Name it (four ideas fill the field), then Create
  playlist, which opens the new list in the sheet's place, or Save name for a rename. An empty name is the error plate;
  a failed save keeps the sheet and the name. The draft of a new one is kept for the session. Never locked: the list
  is yours.
  shortcut: offline, Save name waits like Create rather than queueing (AR-23c's rename queue comes with the shared
  own-edit queue); tablet and wide are phase 5. -->
<script lang="ts" module>
	/** The new playlist's draft, kept while the phone keeps this page (§6: closing keeps it). */
	let draft = '';
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { ApiError, ApiOk, Playlist, PlaylistSummary, SongDetail } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import type { SongView } from '$lib/party/types';
	import IdeaChips from './IdeaChips.svelte';
	import { NAME_MAX, nameOf } from './name';
	import { offlineNow, phoneOwner, readCache } from './cache';
	import { readList } from './playlist';
	import { uuid } from '$lib/uuid';

	/** `id`: the list to rename; none for a new one. `song`: song mode, from G-15 (the new list gets it first);
	 *  `saveCold`: that G-15 came from a cold load, so there's no song sheet under it. */
	let {
		id,
		song,
		saveCold = false,
		onclose
	}: { id?: string; song?: string; saveCold?: boolean; onclose: () => void } = $props();
	const n = t.playlist.name;
	// The layout mounts the sheet afresh for each opening, so its list and song never change while it is open.
	// svelte-ignore state_referenced_locally
	const listId = id;
	// svelte-ignore state_referenced_locally
	const songId = listId ? undefined : song;
	const renaming = !!listId;
	// Song mode's card: the store's copy when it has one, else the detail's (D-36).
	const known = songId ? party.songView(songId) : null;
	let songTitle = $state(known?.title ?? '');
	let songArt = $state<Pick<SongView, 'id' | 'signColour'> | null>(known);
	if (songId && !known)
		void fetch(`/api/songs/${encodeURIComponent(songId)}`)
			.then((r) => r.json() as Promise<ApiOk<SongDetail> | ApiError>)
			.then((b) => {
				if (!b.ok) return;
				songTitle = b.data.song.title;
				// The wire's song carries its sign colour (D-36), as the store reads it.
				const colour = (b.data.song as { signColour?: SongView['signColour'] }).signColour;
				songArt = { id: b.data.song.id, signColour: colour ?? 'pink' };
			})
			.catch(() => {});

	// Rename starts from the list's current name: the phone's copy at once (so a failed read still fills it, the #2632
	// review), then the server's, unless the guest has already typed.
	const store = typeof localStorage === 'undefined' ? undefined : localStorage;
	const owner = phoneOwner(party.me, store, offlineNow(party.connection));
	const kept = listId
		? (readList(store, owner, listId)?.name ?? readCache(store, owner)?.find((p) => p.id === listId)?.name ?? '')
		: '';
	let name = $state(renaming ? kept : draft);
	let empty = $state(false);
	let saving = $state(false);
	let field = $state<HTMLInputElement | null>(null);
	const online = $derived(party.connection === 'online');

	if (listId)
		void fetch(`/api/me/playlists/${encodeURIComponent(listId)}`)
			.then((r) => r.json() as Promise<ApiOk<Playlist> | ApiError>)
			.then((b) => {
				if (b.ok && name === kept) name = b.data.name;
			})
			.catch(() => {});

	$effect(() => {
		if (!renaming) draft = name;
	});

	function pick(idea: string): void {
		name = idea;
		empty = false;
		field?.focus();
	}

	async function submit(): Promise<void> {
		if (saving) return;
		const sent = nameOf(name);
		if (!sent) {
			empty = true;
			await tick();
			field?.focus();
			return;
		}
		saving = true;
		try {
			const res = await fetch(listId ? `/api/me/playlists/${encodeURIComponent(listId)}` : '/api/me/playlists', {
				method: listId ? 'PATCH' : 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: sent })
			});
			const body = (await res.json()) as ApiOk<PlaylistSummary> | ApiError;
			if (!body.ok) {
				// Deleted on another phone: close, and the page shows its gone state.
				if (renaming && body.code === 'not_found') return onclose();
				toast.fail(body.code === 'rate_limited' ? t.errors.rate_limited : t.state.couldntSave);
				return;
			}
			if (renaming) {
				toast.info(t.playlist.toast.renamed(body.data.name), { icon: Check });
				onclose();
			} else if (songId) {
				// Song mode (G-15): the song goes in first, then back to the song sheet (§6), two entries down; over a
				// cold G-15 there is none, so back to G-15, which shows the new list ticked.
				draft = '';
				const put = await fetch(`/api/me/playlists/${encodeURIComponent(body.data.id)}/items`, {
					method: 'PUT',
					headers: { 'content-type': 'application/json', 'idempotency-key': uuid() },
					body: JSON.stringify({ op: 'add', songId })
				}).then((r) => r.json() as Promise<ApiOk<unknown> | ApiError>);
				const say = () =>
					put.ok
						? toast.info(t.playlist.toast.savedNew(songTitle, body.data.name), { icon: Heart })
						: toast.fail(t.state.couldntSave);
				if (page.state.sheet !== 'playlist-name') return say();
				// The toast once the way back has landed: shown on the way, it was lost with the entry.
				const back = new Promise<void>((done) => addEventListener('popstate', () => done(), { once: true }));
				if (saveCold) history.back();
				else history.go(-2);
				await back;
				await tick();
				say();
			} else {
				draft = '';
				toast.info(t.playlist.toast.made(body.data.name), { icon: Heart });
				// In the sheet's place, so Back goes to the page under it, never to the sheet (AT-03): the sheet's shallow
				// entry is taken back first, then the list is a real navigation from that page. (A `replaceState` goto over
				// the shallow entry left SvelteKit showing the list when Back popped it.)
				// Back pressed while it saved (the #2632 review): the sheet's entry is gone and the guest chose where to be,
				// so the toast says it was made and nothing navigates or waits.
				if (page.state.sheet !== 'playlist-name') return;
				const closed = new Promise<void>((done) => addEventListener('popstate', () => done(), { once: true }));
				onclose();
				await closed;
				await goto(resolve('/(client)/playlists/[id]', { id: body.data.id }));
			}
		} catch {
			toast.fail(t.state.couldntSave);
		} finally {
			saving = false;
		}
	}
</script>

<ResponsiveSheet
	open={true}
	title={renaming ? n.titleRename : n.titleNew}
	size="auto"
	data-ui="enc"
	data-screen="G-14"
	data-region="sheet"
	onclose={onclose}
>
	<form
		id="plname-form"
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void submit();
		}}
	>
		<div class="field">
			<label for="plname">{n.label}</label>
			<input
				id="plname"
				bind:this={field}
				bind:value={name}
				maxlength={NAME_MAX}
				autocomplete="off"
				enterkeyhint="done"
				placeholder={n.placeholder}
				aria-invalid={empty || undefined}
				aria-describedby={empty ? 'plErr' : 'plHelp'}
				readonly={saving}
				oninput={() => (empty = false)}
			/>
			{#if empty}
				<Alert variant="error" role="alert" id="plErr" data-plate="error"
					><AlertIcon aria-hidden="true" />
					<AlertTitle>{n.errTitle}</AlertTitle>
					<AlertDescription>{n.errBody}</AlertDescription>
				</Alert>
			{:else}
				<p id="plHelp" class="help">{n.help}</p>
			{/if}
		</div>
		{#if !renaming}
			<div class="field ideas">
				<span class="ctlab">{n.ideas}</span>
				<IdeaChips ideas={n.ideaChips} onpick={pick} />
			</div>
		{/if}
		{#if songId}
			<p class="songcard" data-region="song">
				<span class="rec"><SongArt song={songArt} lit={!!songArt} /></span>
				<span class="what">
					<span class="help">{n.goesIn}</span>
					<b>{songTitle}</b>
				</span>
			</p>
		{/if}
	</form>
	{#snippet footer()}
		<Button
			type="submit"
			form="plname-form"
			variant="primary"
			size="action"
			block
			loading={saving}
			loadingLabel={n.saving}
			disabled={!online || saving}
			disabledReason={online ? undefined : t.state.conn.wait}
			><Check aria-hidden="true" />{renaming ? n.saveName : n.create}</Button
		>
	{/snippet}
</ResponsiveSheet>

<style>
	.form {
		display: grid;
		gap: var(--enc-space-base);
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	label,
	.ctlab {
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	/* The chips' caption in the sign face, close over them (the prototype's `.ctlab`). */
	.ctlab {
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
	}
	.ideas {
		gap: var(--enc-space-2xs);
	}
	/* §3: 56 high, 24 px semibold (≥ 16 px, so iOS doesn't zoom), the focus edge and halo; invalid, the error edge. */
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
	.help {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* Song mode's card (§3, the prototype's `.songcard`): the art at `size.art-row`, then "Goes in first" over the title
	   in the sign face. */
	.songcard {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		margin: 0;
		padding: var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		min-width: 0;
	}
	.songcard .rec {
		display: block;
		flex: none;
		width: var(--enc-size-art-row);
	}
	/* The caption's line is the card's body line, the title a block under it (the prototype's `.songcard div`). */
	.songcard .what {
		display: block;
		flex: 1;
		min-width: 0;
	}
	.songcard b {
		display: block;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		font-stretch: condensed;
		line-height: var(--enc-font-line-height-snug);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
</style>
