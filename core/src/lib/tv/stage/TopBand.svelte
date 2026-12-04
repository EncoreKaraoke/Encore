<!-- C11 TopBand (T-04 §3): who's singing, the song, and the cheer pill. A room notice takes the title's place. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import type { PersonView, SongView, TvNoticeView } from '$lib/party/types';
	import { tvClock } from '../rotation-clock';
	import { nextExpiryIn } from './notices';
	import { noticeAt } from '../notices/queue';
	import TvChip from '../chips/TvChip.svelte';
	import NoticeSentence from '../notices/NoticeSentence.svelte';
	import type { StageCheers } from './types';

	let {
		singer,
		partner = null,
		song,
		cheers,
		notices = []
	}: {
		singer: PersonView;
		partner?: PersonView | null;
		song: SongView;
		cheers: StageCheers;
		notices?: TvNoticeView[];
	} = $props();

	// A wake at the next notice's `expiresAt`, so an expired notice leaves on time (#2411). `clock` is only the wake's
	// signal: both the wake and what shows read the real time, so a notice that arrives after an idle stretch, or
	// already expired, is judged by now, not by the last wake. The wake is a hold on the TV's one clock (TVS-25), so it
	// stops while the page is hidden and lands on its deadline when it is back.
	let clock = $state(0);
	$effect(() => {
		void clock;
		const ms = nextExpiryIn(notices, Date.now());
		if (ms === null) return;
		return tvClock.hold(ms, () => (clock = Date.now()));
	});
	// SHARED TVS-17 top mode: the newest live notice only, no "+N more"; skip and pause are T-06's bands, not this.
	const notice = $derived.by(() => {
		void clock;
		return noticeAt(notices, Date.now())?.notice ?? null;
	});
	const more = $derived(Math.max(0, cheers.people - cheers.recent.length));

	// The measured fit (TV-10): the cheer names give way when the title would fall under 12 em. On resize only.
	let band: HTMLElement | undefined = $state();
	$effect(() => {
		void notice;
		void cheers;
		const el = band;
		if (!el) return;
		const fit = () => {
			const pill = el.querySelector<HTMLElement>('.pill');
			const title = el.querySelector<HTMLElement>('.title, .notice');
			if (!pill || !title) return;
			pill.removeAttribute('data-fit');
			const em = parseFloat(getComputedStyle(title).fontSize);
			if (title.getBoundingClientRect().width < 12 * em) pill.setAttribute('data-fit', 'count');
		};
		fit();
		const ro = new ResizeObserver(fit);
		ro.observe(el);
		return () => ro.disconnect();
	});
</script>

<header class="band" bind:this={band}>
	<TvChip person={singer} partner={partner ?? undefined} size="md" lit />
	{#if notice}
		<p class="notice"><NoticeSentence notice={notice} size="sm" /></p>
	{:else}
		<p class="title">
			<span class="song">{song.title}</span><span class="artist">{t.tv.t04.titleArtist('', song.artist)}</span>
		</p>
	{/if}
	<p class="pill" data-wave={cheers.wave ? '' : undefined} data-damage-exempt="cheer-pill">
		<Clap />
		{#if cheers.people === 0}
			<span class="count">{t.tv.t04.cheerOnPhone}</span>
		{:else}
			<span class="count">{t.tv.t04.cheered(cheers.people)}</span>
			{#if cheers.recent.length && !notice}
				<span class="names"
					>{t.tv.t04.cheerNames(
						cheers.recent.map((p) => p.firstName),
						more
					)}</span
				>
			{/if}
		{/if}
	</p>
</header>

<style>
	.band {
		display: flex;
		align-items: center;
		gap: var(--enc-space-base);
		min-width: 0;
		contain: layout paint;
	}
	.band > :global(.chip) {
		flex: none;
	}
	/* The title asks for 12 em first; the cheer names give way before it (04 §3, Lyric header). */
	.title,
	.notice {
		flex: 1 1 12em;
		min-width: 0;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
	}
	.song {
		color: var(--enc-color-text-primary);
	}
	.artist,
	.notice {
		color: var(--enc-color-text-secondary);
	}
	.pill {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: none;
		margin: 0 0 0 auto;
		padding: var(--enc-space-xs) var(--enc-space-md);
		border: var(--enc-border-tv-tube) solid var(--enc-color-accent-cheer);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-body);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		transform-origin: right center;
	}
	.pill :global(svg) {
		flex: none;
		color: var(--enc-color-accent-cheer);
	}
	/* The wave holds the pill large (T-04 §5); the engine runs the in/out, a still frame shows the hold. */
	.pill[data-wave] {
		transform: scale(1.15);
	}
	.count {
		flex: none;
	}
	.pill:global([data-fit='count']) .names {
		display: none;
	}
	.names {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		font-family: var(--enc-font-family-body);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-secondary);
	}
</style>
