<script lang="ts">
	/* THE READY SHELF: Songs under its Ready chip with an empty box (#1475, once the Library tab). Typing searches
	   instead. Sort, facets and the host's Manage stay behind the disclosure. See docs/FRONTEND.md#the-ready-shelf. */
	import { onMount, untrack } from 'svelte';
	import type { Media, PublicSinger, QueueEntry } from '$lib/contract';
	import type { QueueStore } from '$lib/stores/queue';
	import { room } from '$lib/stores/room';
	import { PENDING_GRACE_MS } from '$lib/stores/room';
	import { DELETE_UNDO_MS, originalKeyLabel, songDisplay, type LibrarySizes } from '$lib/contract';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		artistFacetsOf,
		browseLibrary,
		FACET_CHIP_LIMIT,
		formatBytes,
		LIBRARY_PAGE,
		libraryWindow,
		sortManaged,
		tagFacetsOf,
		type LibrarySort,
		type ManageSort
	} from '$lib/library-browse';
	import SongRow from '$lib/components/SongRow.svelte';
	import type ManageRowT from '$lib/components/ManageRow.svelte';
	import type SameSongT from '$lib/components/SameSong.svelte';
	import { Progress } from '$lib/components/ui/progress';
	import { Badge } from '$lib/components/ui/badge';
	import Icon from '$lib/ui/Icon.svelte';
	import { Button } from '$lib/components/ui/button';
	import SkeletonRows from '$lib/ui/SkeletonRows.svelte';
	import * as Empty from '$lib/components/ui/empty';
	import { toast } from '$lib/ui/toast';
	import { rememberedKey } from '$lib/stores/remembered-key';

	/** `host` is known before the shelf mounts (Songs asks with the chunk), so Manage arriving moves no row. */
	let { onall, host = false }: { onall: () => void; host?: boolean } = $props();

	let me = $state<PublicSinger | null>(null);
	/* `$state.raw`, NOT `$state`, for the three mirrored collections: `sync()` REASSIGNS each one wholesale from the
	   room link and nothing here ever mutates them, so deep reactivity buys nothing and costs a proxy per object.
	   `library` is the whole ready catalog and every Media carries nested `songProfile` and `lyricsCandidates`, so
	   plain `$state` proxies hundreds of nested objects on every sync — on a page whose entire claim is that
	   filtering is instant. Raw still updates on REASSIGNMENT, which is the only way these ever change. If a future
	   edit needs to mutate one in place, it has to reassign instead — that is the trade being made here. */
	let library = $state.raw<Media[]>([]);
	let libraryTags = $state.raw<Record<string, string[]>>({});
	let entries = $state.raw<QueueEntry[]>([]);
	let libraryLoaded = $state(false);
	/** Mirrored beside `libraryLoaded` because this page needs both: loaded says the fetch RETURNED, failed says it
	 *  DIED. Without the second, one dropped request renders "No karaoke tracks yet" over a full library. */
	let libraryFailed = $state(false);
	let noMaker = $state(false);
	let queueSynced = $state(false);
	/* Left un-raw deliberately, and it is not an oversight: Svelte proxies plain objects and arrays, never class
	   instances, so there is no proxy here to avoid. */
	let store = $state<QueueStore | undefined>(undefined);

	/* As on `/`: `sync()` runs ONCE before subscribing, because the link is a singleton that outlives this component,
	   so arriving here from the queue finds it already live and subscribing alone would render an empty shelf. */
	onMount(() => {
		const sync = () => {
			me = room.me;
			library = room.library;
			libraryTags = room.libraryTags;
			libraryLoaded = room.libraryLoaded;
			libraryFailed = room.libraryFailed;
			entries = room.entries;
			store = room.queue;
			// The same verdict the Sing tab reads: with no maker, the empty state must not promise one.
			noMaker = room.noMaker;
			queueSynced = room.queue?.synced ?? false;
		};
		sync();
		const stopMirror = room.subscribe(sync);
		void room.connect();
		/* AN ARRIVAL IS A RETRY, and it is the cheap half of the fix. The one fetch fires at JOIN, inside
		   `connect()`, which is guarded idempotent — so a blip at join poisoned this tab for the rest of the
		   session for a guest who only walks over here later, and no number of tab round trips re-asked. One mount
		   per arrival bounds it by construction, and on a first mount the flag is false, so this is inert in the
		   common case. It does not replace the failure arm below: a guest who is still offline needs to be told. */
		if (room.libraryFailed) void room.refreshLibrary();
		return stopMirror;
	});

	// Tenet 2: no placeholder for a load under PENDING_GRACE_MS, as Songs' search does.
	let slow = $state(false);
	$effect(() => {
		if (libraryLoaded) return;
		const timer = setTimeout(() => (slow = true), PENDING_GRACE_MS);
		return () => clearTimeout(timer);
	});

	let managing = $state(false);
	let sizes = $state.raw<LibrarySizes | null>(null);
	let openId = $state<string | null>(null);

	async function loadSizes() {
		// shim: legacy-adapter. D-03 moved the admin library routes to /api/admin/library/*; A-11's switch replaces this.
		const res = await fetch('/api/admin/library/sizes').catch(() => null);
		if (res?.ok) sizes = (await res.json()) as LibrarySizes;
	}
	/** "Same song?": the likely pairs, and whether their panel is open. */
	let pairs = $state.raw<[string, string][]>([]);
	let sameOpen = $state(false);
	async function loadPairs() {
		const res = await fetch('/api/admin/library/same-song').catch(() => null);
		if (res?.ok) pairs = ((await res.json()) as { pairs: [string, string][] }).pairs;
		if (!pairs.length) sameOpen = false;
	}
	/** The host's Manage row, loaded on the first Manage: a guest's Songs never carries it. */
	let ManageRow = $state<typeof ManageRowT | null>(null);
	let SameSong = $state<typeof SameSongT | null>(null);
	function toggleManage() {
		managing = !managing;
		openId = null;
		sameOpen = false;
		picked.clear();
		if (managing) {
			void loadSizes();
			void loadPairs();
			void import('$lib/components/ManageRow.svelte').then((m) => (ManageRow = m.default));
			void import('$lib/components/SameSong.svelte').then((m) => (SameSong = m.default));
		} else if (sort === 'biggest' || sort === 'least-sung') sort = 'title';
	}
	/** Files copied into the library folder: the folder watch finds them too, this is for not waiting. */
	let looking = $state(false);
	async function lookForFiles() {
		looking = true;
		const res = await fetch('/api/admin/library/rescan', { method: 'POST' }).catch(() => null);
		looking = false;
		if (!res?.ok) return void toast.error("Couldn't look for new files", { duration: 4000 });
		// shim: legacy-adapter. D-46 answers ApiOk<{ found }>; the A-11 switch PR replaces this shelf.
		const added = ((await res.json()) as { data?: { found?: number } }).data?.found ?? 0;
		toast(added ? `${added} new ${added === 1 ? 'file' : 'files'}` : 'No new files', { duration: 4000 });
	}
	/** Resolves once the rows and sizes are re-read, so a caller can act on the redrawn list. */
	async function onManaged() {
		await Promise.all([room.refreshLibrary(), loadSizes(), loadPairs()]);
	}

	/** The bulk selection. "Select all" takes the whole filtered match list, not only the rows rendered so far. */
	const picked = new SvelteSet<string>();
	let bulkBusy = $state(false);
	/** The bar's measured height: two rows when a long count or Keep off pushes the actions down. */
	let barHeight = $state(0);
	function togglePick(mediaId: string) {
		announced = '';
		if (!picked.delete(mediaId)) picked.add(mediaId);
	}
	function pickAll() {
		announced = '';
		if (allPicked) picked.clear();
		else for (const m of rows) picked.add(m.id);
	}
	const allKept = $derived([...picked].every((id) => sizes?.songs[id]?.kept === true));

	type BulkOut = {
		done: string[];
		skipped: { mediaId: string; reason: string }[];
		libraryFile: boolean;
		afterTurn?: number;
		swapLive?: number;
	};
	async function bulk(
		action: 'keep' | 'unkeep' | 'delete' | 'undo' | 'remake' | 'remake-lyrics',
		mediaIds: string[]
	): Promise<BulkOut | null> {
		bulkBusy = true;
		try {
			const res = await fetch('/api/admin/library/bulk', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action, mediaIds })
			});
			const out = (await res.json().catch(() => ({}))) as BulkOut & { detail?: { message?: string } };
			if (!res.ok) {
				toast.error(out.detail?.message ?? "Couldn't change those songs", { duration: 4000 });
				return null;
			}
			return out;
		} catch {
			toast.error("Couldn't reach the server", { duration: 4000 });
			return null;
		} finally {
			bulkBusy = false;
		}
	}
	const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;
	/** Said through the live region, so a result off screen still reaches a screen reader. */
	let announced = $state('');
	/** After Delete or Undo the control that had focus is gone; focus goes to one that stays, once the rows are
	 *  redrawn. `Select all` is not drawn when no rows are left, so `Done` takes it then; with the whole library
	 *  gone neither is, so the empty screen's `Find a song` does. */
	function refocus() {
		// Separate lookups, not one selector list: a list matches in document order, and `Done` comes first.
		requestAnimationFrame(() =>
			(
				document.querySelector<HTMLElement>('[data-testid="pick-all"]') ??
				document.querySelector<HTMLElement>('[data-testid="manage-toggle"]') ??
				document.querySelector<HTMLElement>('[data-testid="library-find"]')
			)?.focus()
		);
	}

	// No toast: it would sit over the bar. Each row's "Kept" and the bar's label say it landed, and so does `announced`.
	async function bulkKeep() {
		const out = await bulk(allKept ? 'unkeep' : 'keep', [...picked]);
		if (!out) return;
		announced = `${songs(out.done.length)} ${allKept ? 'no longer kept' : 'kept'}`;
		void onManaged();
	}

	// The bar steps aside, as for Delete, so the toast has the spot; nothing else on screen changes.
	async function bulkRemake(what: 'sound' | 'lyrics') {
		const out = await bulk(what === 'sound' ? 'remake' : 'remake-lyrics', [...picked]);
		if (!out) return;
		picked.clear();
		void onManaged().then(refocus);
		const noVocals = out.skipped.filter((s) => s.reason === 'no-vocals').length;
		const noVocalsLine = noVocals
			? `${songs(noVocals)} ${noVocals === 1 ? 'has' : 'have'} no vocals to align, so ${noVocals === 1 ? 'it keeps its' : 'they keep their'} lyrics.`
			: null;
		if (!out.done.length) {
			toast.error(noVocalsLine ?? 'Those songs are gone', { duration: 4000 });
			return;
		}
		const queued = what === 'sound' ? out.afterTurn : out.swapLive;
		const its = queued === 1 ? 'its' : 'their';
		toast(`Making the ${what} again for ${songs(out.done.length)}`, {
			duration: 4000,
			description: [
				what === 'sound'
					? 'They stay ready. Each old sound plays until its new one is in, behind everyone’s picks.'
					: 'They stay ready. Each shows its old lyrics until the new ones are in, behind everyone’s picks.',
				queued
					? what === 'sound'
						? `${songs(queued)} in tonight's queue: after ${its} turn.`
						: `${songs(queued)} in tonight's queue: the new lyrics swap in between lines.`
					: null,
				noVocalsLine
			]
				.filter(Boolean)
				.join(' ')
		});
	}

	async function bulkDelete() {
		const out = await bulk('delete', [...picked]);
		if (!out) return;
		// The bar steps aside, so the Undo toast in its place is the one thing to tap.
		picked.clear();
		void onManaged().then(refocus);
		const gone = out.skipped.filter((s) => s.reason === 'unknown').length;
		const held = out.skipped.length - gone;
		const notes = [
			held ? `${songs(held)} stayed: kept, or in tonight's queue` : null,
			gone ? `${songs(gone)} already gone` : null
		].filter((n): n is string => n !== null);
		if (!out.done.length) {
			toast.error(notes.join('. ') || 'Nothing was deleted', { duration: 4000 });
			return;
		}
		toast(`${songs(out.done.length)} deleted`, {
			duration: DELETE_UNDO_MS,
			description: [...notes, out.libraryFile ? 'Library-folder files stay in the folder' : null]
				.filter(Boolean)
				.join('. '),
			action: {
				label: 'Undo',
				onClick: async () => {
					if (await bulk('undo', out.done)) await onManaged();
					refocus();
				}
			}
		});
	}
	// Picks follow the list on screen: a filter change drops them, so Delete never reaches a song out of view.
	$effect(() => {
		void [pickedArtist, pickedTag];
		untrack(() => picked.clear());
	});

	let sort = $state<LibrarySort | ManageSort>('title');
	/** How much of the match list is rendered. Grows on tap; back to one page whenever the match list changes. */
	let revealed = $state(LIBRARY_PAGE);
	/** One at a time, and `null` for "no facet" — the mutual exclusion /api/library imposes on ?artist/?tag. */
	let pickedArtist = $state<string | null>(null);
	let pickedTag = $state<string | null>(null);

	/* Facets from the WHOLE library, never from `rows`: derived from the filtered set they would collapse to the one
	   value you just picked and leave no way back. Capped, because past a dozen chips are a second list to read. */
	const artistFacets = $derived(artistFacetsOf(library).slice(0, FACET_CHIP_LIMIT));
	const tagFacets = $derived(tagFacetsOf(library, libraryTags).slice(0, FACET_CHIP_LIMIT));

	const rows = $derived.by(() => {
		const managed = sort === 'biggest' || sort === 'least-sung' ? sort : null;
		const found = browseLibrary({
			library,
			tags: libraryTags,
			query: '',
			facet: { artist: pickedArtist, tag: pickedTag },
			sort: managed ? 'title' : (sort as LibrarySort)
		});
		return managed && sizes ? sortManaged(found, managed, sizes.songs) : found;
	});
	/** The window actually rendered, and what the reveal control still has behind it. */
	const view = $derived(libraryWindow(rows, revealed));
	const allPicked = $derived(rows.length > 0 && rows.every((m) => picked.has(m.id)));
	const filtering = $derived(pickedArtist !== null || pickedTag !== null);
	/** The sort toggles, as a constant so the template holds no tuple literal to re-type on every render. */
	const SORTS: ReadonlyArray<readonly [LibrarySort, string]> = [
		['title', 'Title'],
		['artist', 'Artist'],
		['newest', 'Newest']
	];
	const MANAGE_SORTS: ReadonlyArray<readonly [ManageSort, string]> = [
		['biggest', 'Biggest'],
		['least-sung', 'Least sung']
	];
	const sorts = $derived(managing ? [...SORTS, ...MANAGE_SORTS] : SORTS);

	let panelOpen = $state(false);
	/** Nothing to refine with one song and no facets, and an empty disclosure is worse than no disclosure. */
	const hasRefinements = $derived(library.length > 1 || artistFacets.length > 1 || tagFacets.length > 1);
	/** NAMES THE ACTIVE FACET, because the panel that shows the pressed chip may be shut: the icon's count badge shows
	 *  that a filter narrows "2 of 9 songs", and this name says which. */
	const panelLabel = $derived(
		pickedArtist ? `Sort & filter, ${pickedArtist}` : pickedTag ? `Sort & filter, ${pickedTag}` : 'Sort & filter'
	);

	const countLabel = $derived(
		filtering
			? `${rows.length} of ${library.length} songs`
			: `${library.length} ${library.length === 1 ? 'song' : 'songs'}`
	);
	/** "214 songs · 12.4 GB of 20 GB", from the media store's own sizes; past the cap, an Over badge says so. */
	const storageLabel = $derived(
		sizes
			? `${countLabel} · ${formatBytes(sizes.totalBytes)}${sizes.capBytes ? ` of ${formatBytes(sizes.capBytes)}` : ''}`
			: countLabel
	);
	const overCap = $derived(!!sizes?.capBytes && sizes.totalBytes > sizes.capBytes);
	const ofCap = (bytes: number) => Math.min(100, (bytes / (sizes?.capBytes || 1)) * 100);

	const queued = $derived(entries.filter((e) => e.status === 'queued'));
	function inMyQueue(mediaId: string): boolean {
		return queued.some((e) => e.mediaId === mediaId && e.singerId === me?.id);
	}

	/** Identical to the home column's, so a row cannot describe the same song differently on two surfaces. */
	const rowMeta = (m: Media) => ({
		title: m.title,
		artist: m.artist,
		artistCanonical: m.artistCanonical,
		thumbnail: m.thumbnail,
		durationSec: m.durationSec,
		viewCount: m.viewCount,
		keyName: originalKeyLabel(m.songProfile) ?? undefined,
		tags: libraryTags[m.id]
	});

	/* Every refinement resets the window: you are looking at a different list, from the top. */
	function pickArtist(artist: string) {
		pickedTag = null;
		pickedArtist = pickedArtist === artist ? null : artist;
		revealed = LIBRARY_PAGE;
	}
	function pickTag(tag: string) {
		pickedArtist = null;
		pickedTag = pickedTag === tag ? null : tag;
		revealed = LIBRARY_PAGE;
	}
	function pickSort(next: LibrarySort | ManageSort) {
		sort = next;
		revealed = LIBRARY_PAGE;
	}
	/** The facet the rows are narrowed by: the zero-state's own control. */
	function clearFilters() {
		pickedArtist = null;
		pickedTag = null;
		revealed = LIBRARY_PAGE;
	}

	function addSong(m: Media) {
		store?.addSong(m.id, rememberedKey(m.id));
		if (navigator.vibrate) navigator.vibrate(8);
		// No action on the toast: the dock opens the Queue from anywhere, so its one job is to say where the song went.
		toast(`Added “${songDisplay(m).title}” to the queue`, { duration: 5000 });
	}
</script>

{#if me}
	<div class="shelf">
		{#if !libraryLoaded}
			{#if slow}<SkeletonRows count={4} label="Loading your library…" />{/if}
		{:else if libraryFailed && library.length === 0}
			<!-- THE FETCH DIED, checked BEFORE the empty-library arm so its "No karaoke tracks yet" copy is unreachable on
				this path. `library.length === 0` is load-bearing: a failed refresh must never replace a shelf of rows. -->
			<Empty.Root>
				<div class="lib-empty">
					<Empty.Header>
						<Empty.Description>Couldn't reach the server — your library didn't load.</Empty.Description>
					</Empty.Header>
					<Button variant="secondary" size="tap" onclick={() => void room.refreshLibrary()}>
						<Icon name="restart" /> Try again
					</Button>
				</div>
			</Empty.Root>
		{:else if library.length === 0}
			<!-- The genuinely empty library: Find a song opens All, where any song can be made. -->
			<Empty.Root>
				<div class="lib-empty">
					<Icon name="library" size="3rem" />
					<Empty.Header>
						<Empty.Title role="heading" aria-level={2}>No karaoke tracks yet</Empty.Title>
						<!-- Held hidden until the verdict, so nothing moves when it lands (p22-phone-connection). -->
						<Empty.Description>
							<span class="promise" class:shown={queueSynced && noMaker}>Can't make new karaoke right now.</span>
						</Empty.Description>
					</Empty.Header>
					<Button variant="secondary" size="tap" onclick={onall} data-testid="library-find">
						<Icon name="search" /> Find a song
					</Button>
				</div>
			</Empty.Root>
		{:else}
			<!-- One box for the head, so a song row never slides up into a cell the disclosure left free. -->
			<div class="lib-meta">
				<!-- "12 of 47": the box hides rows here, it does not fetch them. -->
				<p class="count" role="status" aria-live="polite">
					{managing ? storageLabel : countLabel}
					{#if managing && overCap}<Badge variant="warn">Over</Badge>{/if}
				</p>
				{#if managing && sizes?.capBytes}
					<!-- Kept songs are the bar's start, drawn over the used fill: what eviction can never free. -->
					<div class="storage-bar" data-testid="storage-bar">
						<Progress value={ofCap(sizes.totalBytes)} size="sm" aria-label="Disk used" />
						{#if sizes.keptBytes}
							<span
								class="kept"
								role="img"
								aria-label={`Kept ${formatBytes(sizes.keptBytes)}`}
								style:width={`${ofCap(sizes.keptBytes)}%`}
							></span>
						{/if}
					</div>
				{/if}
				{#if host}
					<Button variant="eyebrow" data-testid="manage-toggle" aria-pressed={managing} onclick={toggleManage}>
						{managing ? 'Done' : 'Manage'}
					</Button>
				{/if}
				{#if managing}
					<Button variant="eyebrow" disabled={looking} onclick={lookForFiles}>
						<Icon name="search" /> Look for new files
					</Button>
				{/if}
				{#if managing && rows.length}
					<Button variant="eyebrow" data-testid="pick-all" onclick={pickAll}>
						{allPicked ? 'Clear picks' : filtering ? `Select all ${rows.length}` : 'Select all'}
					</Button>
				{/if}
				{#if managing && pairs.length}
					<Button
						variant="eyebrow"
						data-testid="same-song-toggle"
						aria-expanded={sameOpen}
						onclick={() => (sameOpen = !sameOpen)}
					>
						Same song? <span class="chip-n">{pairs.length}</span>
					</Button>
				{/if}

				<!-- COLLAPSED BY DEFAULT: expanded, the chip rows are ~200-420px of chrome that push the first song row to
					the dock on a phone. Scrolling songs is the default; the refinements are one tap away. -->
				{#if hasRefinements}
					<Button
						variant="ghost"
						size="tap"
						aria-expanded={panelOpen}
						aria-controls="library-refine"
						aria-label={panelLabel}
						data-testid="refine-toggle"
						onclick={() => (panelOpen = !panelOpen)}
					>
						<Icon name="filter" />
						{#if filtering}<span class="chip-n">1</span>{/if}
					</Button>
					{#if panelOpen}
						<div id="library-refine" class="refine">
							<!-- `aria-pressed`, not a radiogroup: three toggles over one value, and the pressed one IS the sort. -->
							{#if library.length > 1}
								<h2 class="grouphead">Sort</h2>
								<div class="chips">
									{#each sorts as [value, label] (value)}
										<Button
											variant={sort === value ? 'secondary' : 'outline'}
											size="tap"
											aria-pressed={sort === value}
											onclick={() => pickSort(value)}
										>
											{label}
										</Button>
									{/each}
								</div>
							{/if}

							{#if artistFacets.length > 1}
								<h2 class="grouphead">Artists</h2>
								<div class="chips">
									{#each artistFacets as f (f.artist)}
										<Button
											variant={pickedArtist === f.artist ? 'secondary' : 'outline'}
											size="tap"
											aria-pressed={pickedArtist === f.artist}
											onclick={() => pickArtist(f.artist)}
										>
											{f.artist} <span class="chip-n">{f.count}</span>
										</Button>
									{/each}
								</div>
							{/if}

							{#if tagFacets.length > 1}
								<h2 class="grouphead">Tags</h2>
								<div class="chips">
									{#each tagFacets as f (f.tag)}
										<Button
											variant={pickedTag === f.tag ? 'secondary' : 'outline'}
											size="tap"
											aria-pressed={pickedTag === f.tag}
											onclick={() => pickTag(f.tag)}
										>
											{f.tag} <span class="chip-n">{f.count}</span>
										</Button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				{/if}
			</div>

			{#if managing && sameOpen && SameSong}
				<SameSong pairs={pairs} library={library} sizes={sizes} onchanged={onManaged} />
			{/if}
			{#if rows.length}
				{#each view.shown as m (m.id)}
					{#if managing && ManageRow}
						<ManageRow
							media={m}
							info={sizes?.songs[m.id]}
							open={openId === m.id}
							queued={entries.some((e) => e.mediaId === m.id && e.status !== 'done')}
							picked={picked.has(m.id)}
							onpick={() => togglePick(m.id)}
							ontoggle={() => (openId = openId === m.id ? null : m.id)}
							onchanged={onManaged}
						/>
					{:else}
						<SongRow
							{...rowMeta(m)}
							flat
							readiness="ready"
							inQueue={inMyQueue(m.id)}
							onadd={store ? () => addSong(m) : undefined}
						/>
					{/if}
				{/each}
				<!-- A DOOR, not a cap: every matching song stays reachable, just not all in the DOM at once (2000 rows cost
					4.6s on a throttled phone). The remaining count rides on the control, and focus stays on it. -->
				{#if view.hidden > 0}
					<div class="reveal">
						<Button variant="secondary" size="tap" onclick={() => (revealed += LIBRARY_PAGE)}>
							Show {Math.min(LIBRARY_PAGE, view.hidden)} more <span class="chip-n">{view.hidden} left</span>
						</Button>
					</div>
				{/if}
			{:else}
				<!-- Filtered to nothing: it offers the way out. -->
				<Empty.Root>
					<div class="lib-empty tight">
						<Empty.Header>
							<Empty.Description>Nothing here matches.</Empty.Description>
						</Empty.Header>
						<Button variant="secondary" size="tap" onclick={clearFilters}>
							<Icon name="close" /> Clear the filter
						</Button>
					</div>
				</Empty.Root>
			{/if}
		{/if}
		<!-- Mounted for all of Manage, so the count it announces arrives after the region exists. -->
		{#if managing}
			<p class="vh" role="status">{announced || (picked.size ? `${picked.size} picked` : '')}</p>
		{/if}
		<!-- The screen's one fill (the Spotlight), above the dock, only while songs are picked. -->
		{#if managing && picked.size}
			<!-- Room for the bar, so the last row scrolls clear of it. -->
			<div
				class="bar-room"
				aria-hidden="true"
				style:height={barHeight ? `calc(${barHeight}px + var(--space-lg))` : undefined}
			></div>
			<div class="actbar" role="toolbar" aria-label="Picked songs" data-testid="bulk-bar" bind:offsetHeight={barHeight}>
				<span class="n" aria-hidden="true">{picked.size} picked</span>
				<!-- Two pairs that wrap whole and only when they must, so no action is stranded on a row of its own. -->
				<span class="pair">
					<Button variant="ghost" size="tap" disabled={bulkBusy} onclick={() => bulkRemake('sound')}>
						Sound again
					</Button>
					<Button variant="ghost" size="tap" disabled={bulkBusy} onclick={() => bulkRemake('lyrics')}>
						Lyrics again
					</Button>
				</span>
				<span class="pair">
					<Button variant="ghost" size="tap" disabled={bulkBusy} onclick={bulkKeep}>
						{allKept ? 'Keep off' : 'Keep'}
					</Button>
					<Button variant="ghost" size="tap" disabled={bulkBusy} onclick={bulkDelete}>Delete</Button>
				</span>
			</div>
		{/if}
	</div>
{/if}

<style>
	.actbar {
		position: fixed;
		inset-inline: var(--sheet-gutter);
		/* The turn cards' own offset, so a card fully covers the shorter bar with no edge showing below it. */
		inset-block-end: calc(var(--dock-h, 0px) + var(--space-lg));
		/* One layer under "You're up" and "Your song didn't play", which share this spot: the turn wins. */
		z-index: calc(var(--z-dock) - 1);
		max-width: var(--sheet-max);
		margin-inline: auto;
		display: flex;
		/* A long count, or Keep off, takes the actions to a second row rather than past the screen's edge. */
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-xs);
		padding: var(--space-2xs) var(--space-xs) var(--space-2xs) var(--space-lg);
		border-radius: var(--radius-sm);
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 800;
	}
	.actbar .n {
		flex: 1;
		white-space: nowrap;
	}
	.actbar .pair {
		display: flex;
		gap: var(--space-xs);
		/* Right-aligned on a row of its own too. */
		margin-inline-start: auto;
	}
	.bar-room {
		/* One row until the bar is measured; then its own height, so the last song scrolls clear of two rows too. */
		height: calc(var(--tap) + var(--space-lg) + 2 * var(--space-2xs));
	}
	.actbar :global(button) {
		color: inherit;
		font-weight: 800;
		/* Narrow padding, so the bar wraps as little as it can; the tap height is unchanged. */
		padding-inline: var(--space-xs);
	}
	.lib-meta {
		display: contents;
	}
	.count {
		margin: 0 var(--space-2xs) var(--space-md);
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
		font-variant-numeric: tabular-nums;
	}

	.storage-bar {
		position: relative;
		margin: calc(-1 * var(--space-sm)) var(--space-2xs) var(--space-md);
	}
	.kept {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 9px;
		background: var(--ink);
	}

	/* The disclosure's body. A bottom margin only, because each group inside carries its own heading spacing. */
	.refine {
		margin-bottom: var(--space-sm);
	}
	/* THE NESTED REGISTER. These three groupheads are not page sections — they are chip groups inside one
	   disclosure, a nesting level deeper than `/`'s sections, so they take the inter-group rung that app.css's base
	   rule no longer carries. Not cosmetic: this panel's height is the documented reason it is collapsed by default
	   (see the note on the reveal button — ~420px of chrome put the first song row near y=650), and unpinned the
	   section rung measured 16px taller on this panel — 8px at each of its two INTERNAL group boundaries, the first
	   heading's margin collapsing out of this borderless, paddingless box rather than adding a third. This page has
	   no grouphead outside `.refine`, so the override costs the rest of it nothing and /library's geometry is
	   unchanged by the new rung. */
	.refine .grouphead {
		margin-top: var(--space-2xl);
		/* No eyebrows (#1434): dim sentence case, Sing's section heading. */
		font-size: var(--type-meta);
		font-weight: 600;
		letter-spacing: normal;
		text-transform: none;
	}
	/* WRAPS rather than scrolls horizontally: a scroller hides its own overflow, and these are the page's only
	   navigation. Wrapping is also WHY the panel is collapsed by default — nine songs across seven artists and six
	   tags wrapped to ~420px and put the first row at y=650 on a 390x844 phone. The count cap lives in
	   library-browse.ts, so this rule never has to know how many there are. BOTH FIGURES HERE PREDATE A CHIP NARROWING: the `tap` size's inline inset came down 14 -> 12 when app.css retired `--space-xl`, so each chip is 4px narrower and the wrap points can only move in the direction that makes this panel SHORTER — the reason it is collapsed by default stands, the two numbers are an upper bound now. */
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-sm);
		margin-bottom: var(--space-sm);
	}
	.chip-n {
		margin-left: var(--space-xs);
		color: var(--ink-dim);
		font-variant-numeric: tabular-nums;
	}

	/* The reveal control's own box: spacing below the last row belongs to the shelf, not to a shared button. */
	.reveal {
		display: flex;
		justify-content: center;
		margin-top: var(--space-md);
	}

	/* FLEX COLUMN, not grid + place-items: the vendored `Empty.Header` is `display: contents`, so its children become
	   direct children of this box and grid would split the min-height between them. See `.idle` on `/`. */
	.lib-empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-md);
		min-height: 40vh;
		padding: var(--space-2xl) var(--space-md);
		text-align: center;
	}
	.promise:not(.shown) {
		visibility: hidden;
	}
	/* The void is only right when nothing follows the state; a filtered-to-nothing list still has chips above it. */
	.lib-empty.tight {
		min-height: 0;
	}
	/* The space is load-bearing — see the twin rule on `/`. Compound, this matched nothing and the title rendered at
	   the vendored `text-lg`; `empty-title` is a grandchild through `Empty.Header`'s `display: contents`. */
	/* Full --ink, matching `/`'s twin: `.encore-empty` dims its whole subtree, which on a heading this size reads as a
	   placeholder rather than as a title. The SIZE was already right here and is what `/` was brought down to. */
	.lib-empty :global([data-slot='empty-title']) {
		font-size: var(--ph-text-2xl);
		line-height: var(--lh-snug);
		font-weight: 700;
		color: var(--ink);
		overflow-wrap: anywhere;
	}

	/* Wide viewports spend the room on MORE SONGS, not longer rows, exactly as `/` does — and the opt-in is inverted
	   the same way, so a block added here cannot land beside a song row. */
	@media (min-width: 768px) {
		.shelf {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(440px, 1fr));
			gap: 0 var(--space-2xl);
			align-content: start;
		}
		.shelf > :global(*) {
			grid-column: 1 / -1;
		}
		.shelf > :global(.row) {
			grid-column: auto;
		}
		/* One header row over both columns (#1643): `contents` let the count and Sort & filter take a cell each. */
		.lib-meta {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			margin-bottom: var(--space-md);
		}
		.count {
			margin: 0 auto 0 var(--space-2xs);
		}
		.storage-bar,
		.refine {
			flex-basis: 100%;
		}
		.storage-bar {
			margin-top: 0;
		}
	}

	@media (max-height: 480px) {
		/* BOTH selectors in ONE rule, and `.refine .grouphead` has to be named here: it is 0,3,0 against this arm's
		   0,2,0, so without it the nested pin out-cascades the landscape claw-back and silently holds 16px in the
		   case this arm exists to reclaim. */
		.grouphead,
		.refine .grouphead {
			margin: var(--space-sm) var(--space-2xs) var(--space-2xs);
		}
	}
</style>
