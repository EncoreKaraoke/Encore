<!-- ENC-NGTV-001 (next-gen tv.md §2, §4; DL-BLD-328/329): the one header on Between and Singing. Three fixed slots
  and the thread: left (the moment's word, then the singer and Song · Artist), middle (the cheers column, filled by
  ENC-NGTV-005), right (QR mark · code · N here). A fixed height, so every slot keeps one rect on every page and in
  every header state (AT-TV-01); only the left slot's words and the colour (`--m`) change. -->
<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import type { SongClock } from '../stage/lyricsEngine';
	import type { PersonView } from '$lib/party/types';
	import type { TvOnScreenSettings } from '$lib/party/tv-view';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import { ON_SCREEN_DEFAULT, joinShow } from '../on-screen';
	import { glowFlicker } from '../glow-flicker';
	import { t } from '$lib/copy/en-tv';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import LiveNotice from '../notices/LiveNotice.svelte';
	import type { TvNoticeView } from '$lib/party/types';
	import type { Header } from './header';

	let {
		header,
		code,
		here,
		progress = 1,
		cheers,
		notices,
		catchingUp = false,
		clock = null,
		segment = '',
		length = 0,
		then = null,
		onScreen = ON_SCREEN_DEFAULT,
		onnotice,
		flicker = false
	}: {
		header: Header;
		/** The room code as stored ("PINE42"); shown as "PINE 42". */
		code: string;
		here: number;
		/** The song's progress, 0 to 1, while singing; the thread is full otherwise. */
		progress?: number;
		/** The middle column's cheers (ENC-NGTV-005). */
		cheers?: Snippet;
		/** TVS-17 room notices (EncoreUI ruling on #6054): the live one takes Song · Artist's place. */
		notices?: readonly TvNoticeView[];
		/** T-04: the stream stalled and reloads; said in Song · Artist's place, over a notice (#6054). */
		catchingUp?: boolean;
		/** T-04 live: the song clock, its segment and the song's length in s. The thread then runs as one linear
		 *  animation per segment, as BottomBand's fill did (TV-69), and `progress` is not read. */
		clock?: SongClock | null;
		segment?: string;
		length?: number;
		/** D-44 `next: always` (#6054 ruling): the next singer, "Then <Name>" in Song · Artist's place. */
		then?: PersonView | null;
		/** D-44's room settings, one flag each (#6054 ruling): the QR mark (mid-song when `clock` is given), the code,
		 *  the thread's fill. */
		onScreen?: TvOnScreenSettings;
		/** Whether a room notice holds Song · Artist's place (LiveNotice's). */
		onnotice?: (up: boolean) => void;
		/** D-48 `glow-flicker` on: the singer's lit ring flickers once as the header mounts (T-04). */
		flicker?: boolean;
	} = $props();
	const qrShown = $derived(joinShow(onScreen, !!clock) === 'qr');
	// By value: each snapshot is a new settings object, and the thread's effect must re-make only at a segment (TV-69).
	const progressOn = $derived(onScreen.progress);

	// TV-69: one linear WAAPI scaleX per segment, from where the song is to 1 over the time left; no per-second write.
	let fill: HTMLElement | undefined = $state();
	$effect(() => {
		void segment;
		const el = fill;
		if (!clock || !el || !progressOn) return;
		const of = (p: number) => (length > 0 ? Math.min(1, Math.max(0, p / length)) : 0);
		const at = untrack(() => clock.songSec());
		// Stopped, the thread is a still scaleX, not a paused animation: one of those holds a layer all pause (#3800).
		if (!untrack(() => clock.playing)) {
			el.style.transform = `scaleX(${of(at)})`;
			return () => el.style.removeProperty('transform');
		}
		const anim = el.animate([{ transform: `scaleX(${of(at)})` }, { transform: 'scaleX(1)' }], {
			duration: Math.max(Math.max(0, length - at) * 1000, 1),
			easing: 'linear'
		});
		return () => anim.cancel();
	});

	const say = t.tv.header;
	const shown = $derived(t.tv.code(code));
	const detail = $derived.by(() => {
		const d = header.detail;
		if (!d) return null;
		if (d.kind === 'left') return say.left(d.n);
		if (d.kind === 'song-of') return say.songOf(d.name);
		return say.retry(d.sec);
	});
</script>

<header
	class="band"
	aria-label={say.label}
	data-tv-header
	data-word={header.word}
	data-state={header.state ?? undefined}
	data-dim={header.dim ? '' : undefined}
	style:--m={header.tone}
>
	<div class="hl" data-slot="left">
		<span class="hw" data-slot="word">
			{#if header.state === 'offline'}<Wifi class="ic" aria-hidden="true" />{/if}{say[header.word]}
		</span>
		{#if header.who}
			<!-- D-48 glow-flicker (T-04 §12.1a, #3073): the flicker takes the flourish slot (TVS-28c), as TopBand's did. -->
			<span class="ring" data-band-chip {@attach glowFlicker(flicker, { slot: true })}>
				<TvChip person={header.who.person} partner={header.who.partner} size="md" lit={header.who.lit} />
			</span>
		{/if}
		{#snippet songMeta()}
			{#if header.song}
				<span class="sa" data-song-meta>
					<bdi class="ti">{header.song.title}</bdi>{#if header.song.artist}<span class="sep" aria-hidden="true"
						></span><bdi class="ar">{header.song.artist}</bdi>{/if}
				</span>
			{/if}
		{/snippet}
		{#snippet songOrThen()}
			{#if then && !header.state}
				<span class="sa then" data-then
					>{say.then} <bdi class="ti" style:color={slotColour(then.slot)}>{then.firstName}</bdi></span
				>
			{:else}{@render songMeta()}{/if}
		{/snippet}
		<!-- A header state outranks Catching up, and both outrank a notice (offline > couldn't play > last call > notice). -->
		{#if catchingUp && !header.state}<span class="dt tag" data-tag="catching-up">{t.tv.t04.catchingUp}</span>
		{:else if notices && !header.state}<LiveNotice notices={notices} onnotice={onnotice}
				>{@render songOrThen()}</LiveNotice
			>{:else}{@render songOrThen()}{/if}
		{#if detail}<span class="dt">{detail}</span>{/if}
	</div>
	<div class="hm" data-slot="cheers">{@render cheers?.()}</div>
	<div class="hr" data-slot="anchor">
		<span class="vh">{say.join(shown, here)}</span>
		{#if qrShown}<Qr class="qm" aria-hidden="true" />{/if}
		{#if onScreen.code}<span class="code" aria-hidden="true" data-tv-code={code}>{shown}</span>
			<span class="sep" aria-hidden="true"></span>{/if}
		<span class="cnt" aria-hidden="true">{t.tv.whosHere.count(here)}</span>
	</div>
	<span class="thread" aria-hidden="true" style:--p={clock ? undefined : progress}
		><span class="fill" bind:this={fill}></span></span
	>
</header>

<style>
	/* Left | cheers (a fixed column) | the room (a fixed anchor), one fixed height (tv.css .c-a3 .band). */
	.band {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7rem auto;
		align-items: center;
		column-gap: var(--enc-space-md);
		block-size: 3.4rem;
		padding-block-end: var(--enc-space-sm);
		box-sizing: border-box;
		contain: layout paint;
	}
	.band > div {
		align-self: stretch;
	}
	.hl {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-inline-size: 0;
	}
	.hw {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: var(--enc-space-xs);
		color: var(--m);
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-name) / var(--enc-font-line-height-tv-name)
			var(--enc-font-family-sign);
		white-space: nowrap;
	}
	.ring {
		display: flex;
		flex: none;
	}
	.hw :global(.ic) {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	/* Song · Artist on one line: the title holds, the artist gives way first (tv.md §4 No jumps). */
	.sa {
		display: flex;
		flex: 0 1 auto;
		min-inline-size: 0;
		font-size: var(--enc-font-size-tv960-name);
		line-height: var(--enc-font-line-height-tv-name);
		white-space: nowrap;
	}
	/* "Then" is a flex item of its own, whose trailing space a flex line drops: the gap is that space. */
	.sa.then {
		column-gap: 0.25em;
	}
	.sa .ti {
		flex: none;
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sa .ar {
		flex: 0 1 auto;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--enc-color-text-secondary);
	}
	/* The middle dot is a drawn disc, not a glyph: the TV draws no sign outside ASCII (AR-37). */
	.sep {
		flex: none;
		align-self: center;
		inline-size: 0.2em;
		block-size: 0.2em;
		margin-inline: 0.4em;
		border-radius: 50%;
		background: var(--enc-color-text-secondary);
	}
	.dt {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
		line-height: var(--enc-font-line-height-tv-name);
	}
	[data-state='offline'] .dt {
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.hm {
		display: flex;
		align-items: center;
		min-inline-size: 0;
	}
	/* The TV never loads app.css, so its `.vh` idiom is drawn here (TvApp's own is scoped to TvApp). */
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.hr {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.hr :global(.qm) {
		flex: none;
		inline-size: 1.25rem;
		block-size: 1.25rem;
		margin-inline-end: var(--enc-space-2xs);
		color: var(--enc-color-text-secondary);
	}
	.code {
		color: var(--enc-color-text-primary);
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-name) / var(--enc-font-line-height-tv-name)
			var(--enc-font-family-sign);
		letter-spacing: var(--enc-font-tracking-code);
	}
	.hr .sep {
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.cnt {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	/* Reconnecting: the room's anchor waits dimmed with the stage. The words step down to secondary
	   ink rather than fading, so they keep their contrast (QA-08); only the mark fades. */
	[data-dim] .code {
		color: var(--enc-color-text-secondary);
	}
	[data-dim] .hr :global(.qm) {
		opacity: var(--enc-opacity-away);
	}
	/* The thread: song progress while singing, the moment's colour otherwise; transform only (TV-13). */
	.thread {
		position: absolute;
		inset: auto 0 0 0;
		block-size: var(--enc-border-tv-tube);
		overflow: hidden;
		background: var(--enc-color-border-subtle);
	}
	.fill {
		position: absolute;
		inset: 0;
		background: var(--m);
		transform: scaleX(var(--p, 0));
		/* TV-69: the fill moves by its one animation only, never a transition. */
		transition: none;
		transform-origin: left;
	}
</style>
