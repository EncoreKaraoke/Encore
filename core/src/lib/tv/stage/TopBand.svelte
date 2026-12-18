<!-- C11 TopBand (T-04 §3): who's singing and the song. A room notice takes the title's place. No cheer pill since
  DL-BLD-51: cheers live in CheerLayer's lane. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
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
		<!-- The title and its artist (#5644 reverses DL-OWN-24's artist half); no " - " for a song with no artist. -->
		<p class="title" data-tv-role="title" data-song-meta>
			<span class="song">{song.title}</span>{#if song.artist}<span class="artist">{t.tv.t03.byArtist(song.artist)}</span
				>{/if}
		</p>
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
	/* One line: each part ellipsizes in its own box, the artist giving way first, so no part runs past the band. */
	.title {
		display: flex;
		color: var(--enc-color-text-primary);
	}
	.title > span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* The song never shrinks (a fraction of a px would ellipsize it beside a long artist), only caps at the line. */
	.song {
		flex: 0 0 auto;
		max-width: 100%;
	}
	/* `pre`: a flex item strips its leading space, so " - The Killers" would butt onto the title (#3720). */
	.artist {
		flex: 0 1 auto;
		white-space: pre;
	}
	.artist,
	.notice {
		color: var(--enc-color-text-secondary);
	}
</style>
