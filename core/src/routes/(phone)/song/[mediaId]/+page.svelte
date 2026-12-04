<script lang="ts">
	/* Reachable for ANY song id, so the row is fetched from `/api/audit/[mediaId]` rather than read from the room catalog,
	   which only holds songs this room has touched. The link is still subscribed for the live key shift the audit row
	   cannot know. See docs/FRONTEND.md#the-song-page. */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import {
		DELETE_UNDO_MS,
		songDisplay,
		chosenCandidate,
		hasNewerCandidateThanOverride,
		type Media
	} from '$lib/contract';
	import { room } from '$lib/stores/room';
	import { songFacts } from '$lib/song-facts';
	import PageHeader from '$lib/ui/PageHeader.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import RangeBar from '$lib/components/RangeBar.svelte';
	import LyricsReselect from '$lib/components/LyricsReselect.svelte';
	import LyricsNudge from '$lib/components/LyricsNudge.svelte';
	import LyricsWords from '$lib/components/LyricsWords.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Empty from '$lib/components/ui/empty';
	import { Button } from '$lib/components/ui/button';

	/** Only the host re-picks a song's lyrics (the route refuses anyone else), so only the host is offered it. */
	let { data }: { data: { host: boolean } } = $props();

	const mediaId = $derived(page.params.mediaId ?? '');

	let media = $state<Media | null>(null);
	/** How many lyrics changes Undo can go back through; the audit row tells the host only. */
	let lyricsUndo = $state(0);
	let undoTimer: ReturnType<typeof setTimeout> | undefined;
	/** Why the song has no lyrics, when the worker said (LYRICS_NOTES); the audit row tells the host only. */
	let lyricsNote = $state<string | null>(null);
	let loading = $state(true);
	/** A load that failed, as distinct from a song that is genuinely unknown — the two read differently. */
	let loadError = $state<string | null>(null);
	/* `room.offline`, not `!room.connected`: the latter is also true before the first handshake, so the note flashed
	   on every load and pushed the page down (#1433). */
	let offline = $state(false);
	/** The room's live transpose, so the range readout agrees with what the TV is sounding right now. */
	let keyShift = $state(0);

	/* THE LIVE RE-TIME STATUS, which the server already broadcasts and this page simply never read. Without it
	   every tap on a lyrics option fired another align job — each one cancelling the last — with nothing disabled
	   and nothing said, so a guest who tapped twice because the first tap looked like it did nothing was in fact
	   throwing away the work the first tap started. */
	let liveStatus = $state<string | undefined>(undefined);
	/* A LOCAL FLAG AS WELL AS THE LIVE STATUS, because there is a window between the tap and the first broadcast
	   where the server knows nothing yet — and that window is exactly when a guest taps again. Set on pick,
	   cleared the moment the live status takes over or settles, so it can never stick if the request is lost. */
	let justPicked = $state(false);
	const reselecting = $derived(justPicked || liveStatus === 'aligning');

	onMount(() => {
		const sync = () => {
			offline = room.offline;
			keyShift = room.playback.keyShift;
			/* `aligning` is the only status a re-time produces — the full set is queued/downloading/separating/
			   aligning/ready/failed/canceled, and the other non-terminal ones belong to a stems job, which this
			   control does not start. Reading them too would disable the lyrics options while an unrelated
			   separation ran. */
			liveStatus = room.mediaStatus.get(mediaId)?.status;
			if (liveStatus === 'aligning' || liveStatus === 'ready' || liveStatus === 'failed' || liveStatus === 'canceled') {
				justPicked = false;
			}
		};
		sync();
		const stop = room.subscribe(sync);
		// `reselectLyrics`' refusals reach the guest through the phone layout's one `room.onError` sink.
		void room.connect();
		return stop;
	});

	/* AN EFFECT, NOT `onMount`, and that is a bug fix rather than a preference — the same trap `+layout.svelte`
	   documents above its `connect()`. A client-side navigation from one song to another REUSES this component, so
	   the `onMount` fetch never ran a second time and the PREVIOUS song's key, range and lyric candidates stayed on
	   screen under the new URL. Measured at 390x844 on the built app: arriving at a second song page left the
	   heading and the artist reading the FIRST song and fired exactly ONE `/api/audit/` request — permanently, with
	   no spinner to say so. THERE IS NO LONGER A SECOND WAY IN, and that is worth stating rather than quietly dropping:
	   this page used to be reachable mid-song from the now-playing sheet's details button, which lived in the root
	   layout and so was on this page too, re-targeting as the television advances. The sheet is deleted and the door
	   did not move to /queue (measured: `.more-slot a` resolves nowhere in the app), so /queue's now-playing card is the only route
	   here — which makes the stale-data defect above the only arrival case left to get right. `mediaId` is read
	   HERE and passed in rather than read inside `load()`, so the dependency sits at the effect site where it can be
	   seen — an `await` added in front of the fetch would otherwise silently unkey it. */
	$effect(() => {
		void load(mediaId);
	});

	/* `quiet` IS THE RE-READ AFTER OUR OWN WRITE, and it skips both the skeleton and the error arm for a measured
	   reason each. Flipping `loading` swaps the whole body for the skeleton, which UNMOUNTS LyricsReselect and
	   destroys the open/pasting/draft state the guest is standing in — so a confirmation would collapse the
	   disclosure it was confirming. And a refresh that blips must not replace a working screen with the failure
	   arm, so a quiet pass commits only what it actually got. */
	async function load(id: string, quiet = false) {
		if (!quiet) {
			loading = true;
			loadError = null;
		}
		// A 404 is an ANSWER — the id is simply not a song this server knows — so it leaves `row` null and `failed`
		// unset, and the empty state says so. Only a thrown error is a failed load.
		let row: Media | null = null;
		let undo = 0;
		let note: string | null = null;
		let failed: string | null = null;
		try {
			const res = await fetch(`/api/audit/${encodeURIComponent(id)}`);
			if (res.ok) {
				const body = await res.json();
				row = body.media ?? null;
				// shim: legacy-adapter. D-46's lyrics Undo is this phone's last save, within 10 s of it.
				undo = room.canUndoLyrics(id) ? 1 : 0;
				if (undo) {
					clearTimeout(undoTimer);
					undoTimer = setTimeout(() => (lyricsUndo = 0), DELETE_UNDO_MS);
				}
				note = typeof body.lyricsNote === 'string' ? body.lyricsNote : null;
			} else if (res.status !== 404) throw new Error(`HTTP ${res.status}`);
		} catch {
			failed = "Couldn't load this song.";
		}
		/* ONE GUARDED COMMIT, because two navigations can resolve out of order: a response for the song we LEFT
		   landing on this one is the same wrong-song-under-this-URL defect the effect above fixes, and clearing
		   `loading` from a superseded run would show the stale body instead of the skeleton. Measured: a 1500ms
		   response for the song we left, arriving after a 100ms one for the song we are on, is discarded. */
		if (id !== mediaId) return;
		if (quiet) {
			if (row) {
				media = row;
				lyricsUndo = undo;
				lyricsNote = note;
			}
			return;
		}
		media = row;
		lyricsUndo = undo;
		lyricsNote = note;
		loadError = failed;
		loading = false;
		/* NO TOAST FOR THIS SENTENCE. The failure arm below is a `role="alert"` carrying the same words AND the control
		   that acts on them, so toasting it too announced it twice to a screen reader and put the copy somewhere that
		   expires. The layout's `room.onError` sink is a different channel — store messages only. */
	}

	const display = $derived(songDisplay(media ?? undefined));
	const profile = $derived(media?.songProfile ?? null);
	/* The same one call /queue's now-playing card makes — these two surfaces state the same facts and must agree word
	   for word. */
	const facts = $derived(songFacts(profile, keyShift));
	const keyOriginal = $derived(facts.keyOriginal);
	const keySounding = $derived(facts.keySounding);
	const keyShifted = $derived(facts.keyShifted);
	const rangeText = $derived(facts.rangeText);
	const octaves = $derived(facts.octaves);
	// Every fix is kept as a document; only the one showing is listed, and Undo walks the rest.
	const candidates = $derived(
		(media?.lyricsCandidates ?? []).filter((c) => c.textSource !== 'manual' || c.ref === media?.lyricsRef)
	);
	// The lyrics step finished and found none: a "No lyrics" badge with why behind its (i), and Paste (#1221, #1468).
	const noLyricsNote = $derived(
		media?.lyricsStatus === 'ready' && !media.lyricsRef && !candidates.length
			? lyricsNote === 'asr-offline'
				? "The karaoke maker is offline and hasn't downloaded its speech model, so it couldn't listen for the words. Pasted lyrics are timed to the song."
				: lyricsNote === 'asr-babble'
					? "The karaoke maker listened but couldn't make out the words, so it showed none rather than wrong ones. Pasted lyrics are timed to the song."
					: 'None were found for this song. Pasted lyrics are timed to the song.'
			: undefined
	);

	/** Undo and Back to automatic. A re-time they start holds the control through the live `aligning` status;
	 *  a refusal re-reads too, since a stale rev means another change landed. */
	async function change(action: 'undo' | 'auto', songId: string) {
		justPicked = true;
		await room.changeLyrics(action, { mediaId: songId, rev: media?.lyricsEditRev ?? 0 });
		await load(songId, true);
		justPicked = false;
	}

	/** The host's fixed words, re-timed by the worker from the old line timings. True when it landed. */
	async function saveWords(songId: string, lines: { text: string }[]) {
		justPicked = true;
		const ok = await room.changeLyrics('edit', { mediaId: songId, rev: media?.lyricsEditRev ?? 0, lines });
		if (ok) await load(songId, true);
		else justPicked = false;
		return ok;
	}

	const heading = $derived(loading ? 'Song' : display.title || media?.title || 'Unknown song');
</script>

<!-- PageHeader is a SIBLING of `main`, so `--page-measure` has to live on this wrapper to reach it. -->
<div class="song-page">
	<PageHeader title={heading} back={{ href: '/queue', label: 'Back to the queue' }} />

	<main>
		<!-- Offline, the range readout may describe a transpose the TV has moved off, so say so. -->
		{#if offline}
			<p class="offline-note" role="status" aria-live="polite">
				<Icon name="warning" /> Reconnecting…
			</p>
		{/if}

		{#if loading}
			<div class="facts" role="status" aria-busy="true" aria-label="Loading this song…">
				<Skeleton variant="line-short" />
				<Skeleton />
				<Skeleton />
			</div>
		{:else if loadError}
			<!-- RECOVERABLE, in /admin's own shape for its own failed load: this state used to be terminal — no control of
				 any kind, and `load()` re-enterable only by remounting the component, so a one-fetch wifi blip read as
				 "this song is broken" until the guest left and came back. Re-entry is safe: `load` sets `loading` first so
				 the skeleton returns, and the guarded commit still discards a superseded response. The wrapper carries the
				 class because one handed to a child component gets no scoping hash. -->
			<div class="load-error">
				<Empty.Root role="alert">
					<Empty.Header>
						<Empty.Description>{loadError}</Empty.Description>
					</Empty.Header>
					<Empty.Content>
						<Button variant="link" onclick={() => void load(mediaId)}>Try again</Button>
					</Empty.Content>
				</Empty.Root>
			</div>
		{:else if !media}
			<Empty.Root>
				<Empty.Header>
					<Empty.Description>No song with that id.</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			<section class="facts" aria-label="Song details">
				{#if display.artist ?? media.artist}
					<p class="artist">{display.artist ?? media.artist}</p>
				{/if}

				{#if keyOriginal}
					<div class="fact">
						<span class="lab">Key</span>
						<span class="val">
							{keyOriginal}
							{#if keyShifted}
								<span class="arrow"><Icon name="arrow-right" /></span><span class="shifted">{keySounding}</span>
							{/if}
						</span>
					</div>
				{/if}

				{#if rangeText}
					<div class="fact">
						<span class="lab">Range</span>
						<span class="val"
							>{rangeText}{#if octaves !== null}<span class="oct">{octaves} oct</span>{/if}</span
						>
					</div>
					<RangeBar profile={profile} keyShift={keyShift} band={facts.band} />
				{:else}
					<!-- A singable song can have no measured range: the analysis needs a vocals stem. Karaoke's sparkle says what
							is missing, never an empty strip, which reads as "range = zero". -->
					<div class="fact">
						<span class="lab">Range</span>
						<span class="val no-range"><Icon name="sparkle" label="No vocal range yet — that needs karaoke." /></span>
					</div>
				{/if}
			</section>

			<!-- Quick-select only: picking among the ranker's versions. Authoring one is a separate surface. -->
			{#if (candidates.length || noLyricsNote) && data.host}
				<!-- Bound out of the narrowed branch: a callback escapes Svelte's narrowing, so `media.id` inside one reads as
						possibly-null to the checker. -->
				{@const songId = media.id}
				<!-- No `class="lyrics"`: that selector is the TV overlay's e2e contract (tests/playwright/world/selectors.ts). -->
				<section aria-label="Lyrics">
					<h2 class="head">Lyrics</h2>
					<LyricsReselect
						candidates={candidates}
						chosenRef={chosenCandidate(media)?.ref}
						overrideRef={media.lyricsOverrideRef}
						newerExists={hasNewerCandidateThanOverride(media.lyricsCandidates, media.lyricsOverrideRef)}
						pending={reselecting}
						onpick={async (ref) => {
							justPicked = true;
							/* RE-READ OUR OWN WRITE. `media` is only ever assigned by `load()`, and `load()` only ever runs
							   from the `mediaId`-keyed effect, so a re-pick — which does not change the id — could not be
							   observed by the page that caused it: the peek kept reading "Auto-selected" over a durable
							   override until a reload. The socket cannot repair it either; the endpoint publishes
							   `media:status`, which carries no override field, and this row comes from the audit endpoint
							   rather than the room catalog. On a refusal the server never broadcasts anything, so clearing
							   `justPicked` here is the only thing that can release the control. */
							// shim: legacy-adapter. D-46 picks by where the words came from, not by the stored file.
							const source = media?.lyricsCandidates?.find((c) => c.ref === ref)?.textSource;
							if (await room.reselectLyrics(songId, { source, rev: media?.lyricsEditRev ?? 0 }))
								await load(songId, true);
							else justPicked = false;
						}}
						onpaste={async (text) => {
							// Same two jobs as `onpick` — this path used to set no pending flag at all — plus the boolean the
							// control needs to keep the guest's pasted verse when the server says no.
							justPicked = true;
							const ok = await room.reselectLyrics(songId, { text, rev: media?.lyricsEditRev ?? 0 });
							if (ok) await load(songId, true);
							else justPicked = false;
							return ok;
						}}
						undoable={lyricsUndo > 0}
						changed={!!media.lyricsOverrideRef}
						onundo={() => void change('undo', songId)}
						onauto={() => void change('auto', songId)}
						emptyNote={noLyricsNote}
					/>
				</section>
			{/if}
			{#if media.lyricsRef && data.host}
				{@const songId = media.id}
				<section class="words" aria-label="Words">
					<h2 class="head">Words</h2>
					<LyricsWords
						lyricsRef={media.lyricsRef}
						words={media.lyricsOverrideText}
						pending={reselecting}
						onsave={(lines) => saveWords(songId, lines)}
					/>
				</section>
				<section aria-label="Timing">
					<h2 class="head">Timing</h2>
					<LyricsNudge offsetMs={media.lyricsOffsetMs ?? 0} send={(offsetMs) => room.nudgeLyrics(songId, offsetMs)} />
				</section>
			{/if}
		{/if}
	</main>
</div>

<style>
	.song-page {
		/* Set the measure, or PageHeader falls back to the shell's cap and stops agreeing with the column under it. Prose
			   width, as on /settings: this is a labelled fact list, not a grid of rows. */
		--page-measure: var(--measure-prose);
	}
	main {
		flex: 1;
		max-width: var(--page-measure);
		margin-inline: auto;
		width: 100%;
		box-sizing: border-box;
		/* Reserves the dock in normal flow; no env() term — the tab bar inside it carries the only one. */
		padding: var(--space-xs) var(--space-2xl) calc(var(--dock-h, 0px) + 28px);
	}
	.offline-note {
		display: flex;
		align-items: center;
		gap: var(--space-xs);
		margin: 0 0 var(--space-md);
		color: var(--warn);
		font-size: var(--ph-text-sm);
	}
	/* Dimmed by token, never by an ancestor opacity. And --danger-ink, NOT the --warn rule above: `.offline-note`
	   really does self-heal on the next backoff tick, a song that would not load does not, and one colour for both told a
	   guest to relax about the only thing on this page they had to act on. The ink now has to reach THROUGH the Empty
	   primitive — hence `:global` on its slot, the same escape `LyricsReselect` uses for its textarea — and the size
	   declaration is gone with the bare `<p>`: the description takes the primitive's own rung, which is what makes this
	   state read identically to /admin's failed load. */
	.load-error {
		margin: 0 0 var(--space-md);
	}
	.load-error :global([data-slot='empty-description']) {
		color: var(--danger-ink);
	}
	/* Flat on the ground (redesign §2, #1433): no surface, so no inset either, and the facts align with the headings. */
	.facts {
		margin: 0 0 var(--space-md);
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
	}
	.artist {
		margin: 0;
		font-size: var(--ph-text-base);
		color: var(--ink-dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.fact {
		display: flex;
		align-items: baseline;
		gap: var(--space-md);
		/* Wraps rather than truncating: both halves are short, and a clipped key is a wrong key. */
		flex-wrap: wrap;
	}
	.lab {
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
		min-width: 0;
	}
	.val {
		display: inline-flex;
		align-items: center;
		gap: var(--space-sm);
		margin-left: auto;
		font-size: var(--ph-text-base);
		font-weight: 700;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
	}
	.arrow {
		display: inline-grid;
		place-items: center;
		color: var(--ink-dim);
	}
	.shifted {
		color: var(--warn);
	}
	.oct {
		margin-left: var(--space-sm);
		font-size: var(--ph-text-xs);
		font-weight: 500;
		color: var(--ink-dim);
	}
	.no-range {
		color: var(--ink-dim);
	}
	/* A quiet section heading in sentence case, as on /queue: the redesign drops the uppercase eyebrows. */
	.head {
		margin: var(--space-2xl) 0 var(--space-2xs);
		font-size: var(--ph-text-xs);
		font-weight: 600;
		color: var(--ink-dim);
	}
	@media (min-width: 768px) {
		main {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			align-content: start;
		}
	}
	/* The laptop layout (--bp-lg, proposal 32): the facts, Lyrics and Timing keep a phone-wide column on the left, and
	   the Words take the rest of the page on the right, from the top, for the box and its timed lines side by side.
	   Only with Words: a guest, or a song with no lyrics, keeps the one centred column. */
	@media (min-width: 1200px) {
		.song-page:has(.words) {
			--page-measure: var(--measure-grid);
		}
		main:has(> .words) {
			grid-template-columns: minmax(0, 20rem) minmax(0, 1fr);
			column-gap: calc(2 * var(--space-4xl));
		}
		main:has(> .words) > :global(*) {
			grid-column: 1;
		}
		main > .words {
			grid-column: 2;
			grid-row: 1 / span 6;
		}
		.words > .head {
			margin-top: 0;
		}
	}
</style>
