<!-- T-04 Mid-song lyric stage (screens/tv/T-04): C11's stage for scene `singing`. The turn's LyricDoc is read once
  (`now.lyricsUrl`), built into lines, and the engine drives their wipes off the song clock; the stage's `current`
  and the instrumental count are the only state it writes, at most once per line and once a second. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { LyricDoc, TvSnapshot } from '$lib/contract';
	import { noticeViews } from '../notices/queue';
	import LyricStage from '../stage/LyricStage.svelte';
	import { buildLines, createLyricsEngine, type LyricsEngine } from '../stage/lyricsEngine';
	import type { BuiltLine } from '../stage/types';
	import { lyricsOfDoc, nowViewOf, serverClock, stageRoomOf, turnViewOf } from './t04';

	/** `words`: T-14's copy, the same turn and engine, centred words only (LyricStage's own variant). */
	let { tv, variant = 'stage' }: { tv: TvSnapshot; variant?: 'stage' | 'words' } = $props();

	const now = $derived(tv.now ? nowViewOf(tv.now, tv.people) : null);
	const nextUp = $derived(turnViewOf(tv.nextUp, tv.people));
	const notices = $derived(noticeViews(tv.notices, tv.people));
	const room = $derived(stageRoomOf(tv.room));
	const clock = serverClock(() => tv.now);
	// A pause, a resume or a seek: the progress animation is re-created then and only then (TV-69).
	const segment = $derived(tv.now ? `${tv.now.state}@${tv.now.positionAt}:${tv.now.positionSec}` : '');

	// Raw: the engine matches the rows' lines by identity, so they must not be proxied.
	let lines = $state.raw<BuiltLine[] | null>(null);
	let current = $state(0);
	let count = $state<number | null>(null);
	let engine = $state.raw<LyricsEngine | null>(null);

	// Once per turn: read its LyricDoc, build its lines, start its engine. The previous turn's go with it (TVS-42).
	const turnId = $derived(tv.now?.turnId ?? null);
	const url = $derived(tv.now?.lyricsUrl ?? '');
	$effect(() => {
		const id = turnId;
		const src = url;
		const duet = untrack(() => !!tv.now?.partner);
		// While the doc is on its way the region is empty; "No lyrics" is only for a turn that has none.
		lines = src ? [] : null;
		current = 0;
		if (!id || !src) return;
		let gone = false;
		let made: LyricsEngine | null = null;
		void fetch(src)
			.then((r) => (r.ok ? (r.json() as Promise<LyricDoc>) : null))
			.then((doc) => {
				if (gone) return;
				// A doc that can't be read is a song with no lyrics, never an empty region all song.
				if (!doc) return void (lines = null);
				const built = buildLines(lyricsOfDoc(doc), duet);
				made = createLyricsEngine({
					clock,
					lines: built,
					onLine: (i) => (current = i),
					onCount: (s) => (count = s)
				});
				lines = built.length ? built : null;
				engine = made;
			})
			.catch(() => {
				if (!gone) lines = null;
			});
		return () => {
			gone = true;
			made?.destroy();
			engine = null;
		};
	});
	// A seek or a resume re-anchors the clock; the engine puts every pair back on it at once (TV-22).
	$effect(() => {
		void segment;
		untrack(() => engine)?.resync();
	});
</script>

{#if now}
	<div class="t04" data-screen-part={variant === 'words' ? 'T-14' : 'T-04'}>
		<LyricStage
			variant={variant}
			now={now}
			lines={lines}
			current={current}
			instrumentalSec={count ?? 0}
			nextUp={nextUp}
			notices={notices}
			lastCall={tv.room.lastCall}
			phase={tv.room.phase}
			room={room}
			engine={engine}
			clock={clock}
			segment={segment}
		/>
	</div>
{/if}

<style>
	.t04 {
		block-size: 100%;
	}
</style>
