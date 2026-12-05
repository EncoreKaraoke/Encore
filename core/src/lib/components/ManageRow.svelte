<script lang="ts">
	/* A Ready shelf row in the host's Manage mode, with its song sheet. Host only; see docs/FRONTEND.md#the-ready-shelf. */
	import { DELETE_UNDO_MS, songDisplay, type LibrarySizes, type Media } from '$lib/contract';
	import { formatBytes } from '$lib/library-browse';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Switch } from '$lib/components/ui/switch';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Badge } from '$lib/components/ui/badge';
	import Icon from '$lib/ui/Icon.svelte';
	import { toast } from '$lib/ui/toast';

	let {
		media,
		info,
		open,
		queued,
		picked,
		ontoggle,
		onpick,
		onchanged
	}: {
		media: Media;
		info: LibrarySizes['songs'][string] | undefined;
		open: boolean;
		/** Playing or still to come tonight; the server refuses its delete. */
		queued: boolean;
		/** In the bulk selection. */
		picked: boolean;
		ontoggle: () => void;
		onpick: () => void;
		/** The library or the sizes changed; re-read both. */
		onchanged: () => void;
	} = $props();

	const shown = $derived(songDisplay(media));
	const artist = $derived(shown.artist ?? '');
	const kept = $derived(info?.kept === true);
	const byline = $derived([artist, kept ? 'Kept' : null].filter(Boolean).join(' · '));
	const facts = $derived(
		[
			artist,
			info ? formatBytes(info.bytes) : null,
			info ? `sung ${info.plays} ${info.plays === 1 ? 'time' : 'times'}` : null
		]
			.filter(Boolean)
			.join(' · ')
	);

	let naming = $state(false);
	let title = $state('');
	let busy = $state(false);

	/** On a short phone a sheet opened low would sit under the dock; bring all of it into view. */
	function reveal(el: HTMLElement) {
		el.scrollIntoView({ block: 'nearest' });
	}

	// shim: legacy-adapter. D-46's refusals carry a code and `detail.reason`, not a sentence; the A-11 switch PR
	// replaces this sheet.
	const REASON: Record<string, string> = {
		kept: 'This song is kept; turn Keep off first',
		queued: "It's in tonight's queue; delete it after its turn"
	};

	/** `/api/admin/library/{mediaId}{rest}` (D-46). */
	async function send(
		method: string,
		rest: string,
		body?: Record<string, unknown>
	): Promise<Record<string, unknown> | null> {
		busy = true;
		try {
			const res = await fetch(`/api/admin/library/${encodeURIComponent(media.id)}${rest}`, {
				method,
				headers: { 'content-type': 'application/json' },
				...(body ? { body: JSON.stringify(body) } : {})
			});
			const out = (await res.json().catch(() => ({}))) as Record<string, unknown>;
			if (!res.ok) {
				const detail = out.detail as { message?: unknown; reason?: unknown } | undefined;
				const why = typeof detail?.reason === 'string' ? REASON[detail.reason] : detail?.message;
				toast.error(typeof why === 'string' ? why : "Couldn't change that song", { duration: 4000 });
				return null;
			}
			return out;
		} catch {
			toast.error("Couldn't reach the server", { duration: 4000 });
			return null;
		} finally {
			busy = false;
		}
	}

	function startNaming() {
		title = shown.title;
		naming = true;
	}

	async function saveName() {
		if (await send('PATCH', '', { title })) {
			naming = false;
			onchanged();
		}
	}

	async function setKeep(keep: boolean) {
		if (await send('PUT', '/keep', { kept: keep })) onchanged();
	}

	async function remake(what: 'sound' | 'lyrics') {
		// shim: legacy-adapter. D-15 B9 moved it to /api/admin/library/{mediaId}/remake, answering ApiOk<{ jobId, held }>;
		// `held` is the old "after its turn" line's nearest. The A-11 switch PR replaces this sheet.
		const out = await send('POST', '/remake', { what });
		if (!out) return;
		onchanged(); // a last failure's line goes: this remake is now the latest
		const held = (out.data as { held?: boolean } | undefined)?.held;
		toast(held ? `Making the ${what} again when a worker is back` : `Making the ${what} again`, {
			duration: 4000,
			description:
				what === 'sound'
					? 'The song stays ready. Its old sound plays until the new one is in.'
					: 'The song stays ready. Its old lyrics show until the new ones are in.'
		});
	}

	async function remove() {
		const out = await send('DELETE', '');
		if (!out) return;
		const undo = (out.data as { undo?: string } | undefined)?.undo;
		const name = shown.title;
		// Closed first, so an Undo brings the row back shut.
		if (open) ontoggle();
		onchanged();
		toast(`“${name}” deleted`, {
			duration: DELETE_UNDO_MS,
			description: media.source === 'local' ? 'Your file stays in the library folder' : undefined,
			action: {
				label: 'Undo',
				onClick: async () => {
					if (await send('POST', '/restore', { undo })) onchanged();
				}
			}
		});
	}
</script>

<!-- A remake that failed: the badge in its line, the reason one tap away; its name carries both. -->
{#snippet failed(why: string | null | undefined, what: string, testid: string)}
	{#if why}
		<details class="failed" data-testid={testid}>
			<summary aria-label={`${what} failed: ${why}`}><Badge variant="bad">Failed</Badge></summary>
			<p>{why}</p>
		</details>
	{/if}
{/snippet}

<div class="manage-row" data-testid="manage-row">
	<label class="pick">
		<Checkbox checked={picked} onCheckedChange={onpick} aria-label={`Pick ${shown.title}`} />
	</label>
	<button class="open" aria-expanded={open} onclick={ontoggle}>
		<span class="t">{shown.title}</span>
		{#if byline}<span class="by">{byline}</span>{/if}
	</button>
	{#if info}<span class="size" data-testid="song-size">{formatBytes(info.bytes)}</span>{/if}
</div>

{#if open}
	<section class="sheet" aria-label={`Manage ${shown.title}`} data-testid="song-sheet" use:reveal>
		<h2 class="sheet-t">{shown.title}</h2>
		<p class="sheet-facts">{facts}</p>

		{#if naming}
			<form
				class="naming"
				onsubmit={(e) => {
					e.preventDefault();
					void saveName();
				}}
			>
				<!-- shim: legacy-adapter. D-46's rename is the title only (1-120); the artist row went with the old route. -->
				<label>Title <Input bind:value={title} maxlength={120} required /></label>
				<div class="naming-actions">
					<Button type="button" variant="ghost" size="tap" onclick={() => (naming = false)}>Cancel</Button>
					<Button type="submit" variant="secondary" size="tap" disabled={busy || !title.trim()}>Save</Button>
				</div>
			</form>
		{:else}
			<div class="line">
				<span>Name and artist</span>
				<Button variant="ghost" size="icon" aria-label="Change name" onclick={startNaming}>
					<Icon name="pencil" />
				</Button>
			</div>
		{/if}
		<div class="line">
			<span>Lyrics</span>
			{@render failed(info?.lyricsRemakeFailed, 'Lyrics again', 'lyrics-remake-failed')}
			<span class="acts">
				<Button variant="ghost" size="tap" disabled={busy || !media.vocalsRef} onclick={() => remake('lyrics')}
					>Lyrics again</Button
				>
				<!-- A-12's page (#2822): the old song page goes with the phone switch. -->
				<Button
					variant="ghost"
					size="icon"
					aria-label="Fix lyrics"
					href={`/admin/library/${encodeURIComponent(media.id)}`}
				>
					<Icon name="pencil" />
				</Button>
			</span>
		</div>
		<div class="line">
			<span>Sound</span>
			{@render failed(info?.remakeFailed, 'Sound again', 'remake-failed')}
			<Button variant="ghost" size="tap" disabled={busy} onclick={() => remake('sound')}>Sound again</Button>
		</div>
		<label class="line">
			<span>Keep on this machine</span>
			<Switch checked={kept} disabled={busy} onCheckedChange={(v) => void setKeep(v)} />
		</label>
		<div class="line">
			<!-- Locked, not hidden: the server refuses a queued or kept song's delete, and the name says which. -->
			<Button
				variant="ghost"
				size="tap"
				class="delete"
				disabled={busy || queued || kept}
				aria-label={queued ? "Delete, after tonight's turn" : kept ? 'Delete, once Keep is off' : undefined}
				onclick={remove}
			>
				{#if queued || kept}<Icon name="lock" />{/if}
				Delete
			</Button>
		</div>
	</section>
{/if}

<style>
	/* Flat, as `SongRow flat` beside it (#1434): ink on the ground with a hairline between rows, no card. */
	.manage-row {
		display: flex;
		align-items: center;
		gap: var(--space-md);
		padding: var(--step-8) 0;
		min-height: 64px;
		border-bottom: 1px solid var(--role-rule);
	}
	/* The label, not the 18px box, is the tap target; pulled out by its own inset so the box lines up with the titles. */
	.pick {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: var(--tap);
		min-height: var(--tap);
		margin-inline-start: calc((18px - var(--tap)) / 2);
		cursor: pointer;
	}
	.open {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		min-height: var(--tap);
		padding: 0;
		background: none;
		border: 0;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.t {
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.by,
	.size,
	.sheet-facts,
	.failed p {
		color: var(--ink-dim);
		font-size: var(--ph-text-sm);
	}
	/* Closed, the badge sits after the line's name; open, it and the reason take a row of their own under it. */
	.failed {
		margin-inline-end: auto;
	}
	.failed[open] {
		order: 1;
		flex-basis: 100%;
	}
	.failed summary {
		display: flex;
		align-items: center;
		min-height: var(--tap);
		cursor: pointer;
		list-style: none;
	}
	.failed summary::-webkit-details-marker {
		display: none;
	}
	.failed p {
		margin: 0 0 var(--space-xs);
		overflow-wrap: anywhere;
	}
	.size {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.sheet {
		margin-bottom: var(--space-md);
		padding: var(--space-md);
		border-radius: var(--radius-sm);
		background: var(--card2);
		/* The dock covers the bottom of the viewport, so `reveal` stops above it. */
		scroll-margin-bottom: calc(var(--dock-h, 0px) + var(--space-md));
	}
	.sheet-t {
		margin: 0;
		font-size: var(--ph-text-lg);
		overflow-wrap: anywhere;
	}
	.sheet-facts {
		margin: var(--space-2xs) 0 var(--space-sm);
	}
	.line {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 var(--space-md);
		min-height: var(--tap);
		border-top: 1px solid var(--role-rule);
	}
	.acts {
		display: flex;
		gap: var(--space-xs);
	}
	.line :global(.delete) {
		color: var(--danger-ink);
		padding-inline: 0;
	}
	.naming {
		display: grid;
		gap: var(--space-sm);
		padding-block: var(--space-sm);
		border-top: 1px solid var(--role-rule);
	}
	.naming label {
		display: grid;
		gap: var(--space-2xs);
		font-size: var(--ph-text-sm);
	}
	.naming-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-sm);
	}
</style>
