<!-- ENC-NGTV-001 (next-gen tv.md §2, §4; DL-BLD-328/329): the one header on Between and Singing. Three fixed slots
  and the thread: left (the moment's word, then the singer and Song · Artist), middle (the cheers column, filled by
  ENC-NGTV-005), right (QR mark · code · N here). A fixed height, so every slot keeps one rect on every page and in
  every header state (AT-TV-01); only the left slot's words and the colour (`--m`) change. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy/en-tv';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import WifiOff from '$lib/components/enc/icons/WifiOff.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import type { Header } from './header';

	let {
		header,
		code,
		here,
		progress = 1,
		cheers
	}: {
		header: Header;
		/** The room code as stored ("PINE42"); shown as "PINE 42". */
		code: string;
		here: number;
		/** The song's progress, 0 to 1, while singing; the thread is full otherwise. */
		progress?: number;
		/** The middle column's cheers (ENC-NGTV-005). */
		cheers?: Snippet;
	} = $props();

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
			{#if header.state === 'offline'}<WifiOff class="ic" aria-hidden="true" />{/if}{say[header.word]}
		</span>
		{#if header.who}
			<TvChip person={header.who.person} partner={header.who.partner} size="md" lit={header.who.lit} />
		{/if}
		{#if header.song}
			<span class="sa" data-song-meta>
				<bdi class="ti">{header.song.title}</bdi>{#if header.song.artist}<span class="sep" aria-hidden="true"
					></span><bdi class="ar">{header.song.artist}</bdi>{/if}
			</span>
		{/if}
		{#if detail}<span class="dt">{detail}</span>{/if}
	</div>
	<div class="hm" data-slot="cheers">{@render cheers?.()}</div>
	<div class="hr" data-slot="anchor">
		<span class="vh">{say.join(shown, here)}</span>
		<Qr class="qm" aria-hidden="true" />
		<span class="code" aria-hidden="true">{shown}</span>
		<span class="sep" aria-hidden="true"></span>
		<span class="cnt" aria-hidden="true">{t.tv.whosHere.count(here)}</span>
	</div>
	<span class="thread" aria-hidden="true" style:--p={progress}></span>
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
	.thread::after {
		content: '';
		position: absolute;
		inset: 0;
		background: var(--m);
		transform: scaleX(var(--p));
		transform-origin: left;
	}
</style>
