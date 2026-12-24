<!-- C11 TopBand (T-04 §3): who's singing and the song's title. A room notice takes the title's place. No cheer pill:
  cheers live in the next-gen header's middle column (TvReacts, #6055). -->
<script lang="ts">
	import type { PersonView, SongView, TvNoticeView } from '$lib/party/types';
	import { tvClock } from '../rotation-clock';
	import { serverClock } from '../server-clock.svelte';
	import { nextExpiryIn } from './notices';
	import { noticeAt } from '../notices/queue';
	import TvChip from '../chips/TvChip.svelte';
	import NoticeSentence from '../notices/NoticeSentence.svelte';
	import { tellShown } from '../notices/said.svelte';
	import { glowFlicker } from '../glow-flicker';

	let {
		singer,
		partner = null,
		song,
		notices = [],
		flicker = false,
		onnotice
	}: {
		singer: PersonView;
		partner?: PersonView | null;
		song: SongView;
		notices?: TvNoticeView[];
		/** D-48 `glow-flicker` on: the lit ring flickers once as the band mounts (T-04 §12.1a, #3073). */
		flicker?: boolean;
		/** Told whether a room notice is up in the title's place (TVS-34a: it covers the visualizer). */
		onnotice?: (up: boolean) => void;
	} = $props();

	// A wake at the next notice's `expiresAt`, so an expired notice leaves on time (#2411). `clock` is only the wake's
	// signal: both the wake and what shows read the real time, so a notice that arrives after an idle stretch, or
	// already expired, is judged by now, not by the last wake. The wake is a hold on the TV's one clock (TVS-25), so it
	// stops while the page is hidden and lands on its deadline when it is back.
	let clock = $state(0);
	$effect(() => {
		void clock;
		// Expiries are core's times, read on core's clock (#5262).
		const ms = nextExpiryIn(notices, serverClock.now());
		if (ms === null) return;
		return tvClock.hold(ms, () => (clock = Date.now()));
	});
	// SHARED TVS-17 top mode: the newest live notice only, no "+N more"; skip and pause are T-06's bands, not this.
	const notice = $derived.by(() => {
		void clock;
		return noticeAt(notices, serverClock.now())?.notice ?? null;
	});
	$effect.pre(() => onnotice?.(!!notice));
	// Said by TvApp's notice status line, mounted all along (#4835); `.notice` itself isn't a live region.
	$effect(() => tellShown(notice));
</script>

<header class="band">
	<!-- T-04 is at its 4 layers, so the flicker takes the flourish slot (TVS-28c): a cheer in flight keeps it lit and
	  still, and chips queue behind it for its 1.2 s. -->
	<span class="ring" data-band-chip {@attach glowFlicker(flicker, { slot: true })}>
		<TvChip person={singer} partner={partner ?? undefined} size="md" lit />
	</span>
	{#if notice}
		<p class="notice"><NoticeSentence notice={notice} size="sm" /></p>
	{:else}
		<!-- The title alone, no artist (DL-OWN-24). -->
		<p class="title" data-tv-role="title" data-song-meta>{song.title}</p>
	{/if}
</header>

<style>
	.band {
		display: flex;
		align-items: center;
		gap: var(--enc-space-base);
		min-width: 0;
		contain: layout paint;
	}
	.ring {
		display: flex;
		flex: none;
	}
	/* The title takes the rest of the band, one line then "…", never under 12em (04 §3, Lyric header; T-04 §3). */
	.title,
	.notice {
		flex: 1 1 0;
		min-width: 12em;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
	}
	.title {
		color: var(--enc-color-text-primary);
	}
	.notice {
		color: var(--enc-color-text-secondary);
	}
</style>
