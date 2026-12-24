<!-- What the TV shows around the words, over TvPreview's picture (its `overlay`): Next with the next singer's chip, the
  cheers count, the join QR and code, and the progress bar (C-06 §3; ENC-NGSET-004's TV and sound). The pills are
  `rem`, capped so they stay inside the picture; Next and the code sit in TvPreview's row under the lines, so the lines
  never run under them (#3816); cheers is up by the chip and the bar on the picture's foot. The bar takes `--sc`, the
  singer's colour, from the page. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';

	let {
		next,
		cheers,
		qr,
		code,
		progress = false,
		person,
		shownCode,
		count
	}: {
		next: boolean;
		cheers: boolean;
		qr: boolean;
		code: boolean;
		progress?: boolean;
		person: PersonView | null;
		/** The room code as the TV writes it (`showCode`). */
		shownCode: string;
		count: number;
	} = $props();

	const k = t.room.tvScreen;
</script>

{#if next && person}
	<span class="pill next" data-pill="next">{k.nextPill} <SingerChip person={person} size="sm" truncate /></span>
{/if}
{#if cheers}
	<span class="pill cheers" data-pill="cheers"><Clap aria-hidden="true" />{k.cheers(count)}</span>
{/if}
{#if qr || code}
	<span class="pill qr" data-pill={qr ? 'qr' : 'code'}
		>{#if qr}<Qr aria-hidden="true" />{/if}<b>{shownCode}</b></span
	>
{/if}
{#if progress}<span class="bar" data-pill="progress"><i></i></span>{/if}

<style>
	.pill {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		max-width: 46%;
		padding: var(--enc-space-3xs) var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-glass);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-min);
		line-height: var(--enc-font-line-height-sign);
		white-space: nowrap;
		overflow: hidden;
	}
	.pill :global(svg) {
		flex: none;
		width: 1.1em;
		height: 1.1em;
	}
	.cheers {
		position: absolute;
		top: 3cqi;
		right: 3cqi;
	}
	/* Next takes the row the code leaves, not a fixed share, so a short name is whole at 320 (#4177); a long one
	   still truncates. */
	.next {
		max-width: none;
		min-width: 0;
	}
	/* The code never shrinks in the row; Next gives way (its name truncates). */
	.qr {
		flex: none;
		margin-inline-start: auto;
	}
	.qr b {
		font-family: var(--enc-font-family-sign);
		letter-spacing: var(--enc-font-tracking-code);
		text-transform: uppercase;
	}
	.bar {
		position: absolute;
		inset: auto 0 0;
		height: 1.2cqi;
		background: var(--enc-color-surface-base);
	}
	.bar i {
		display: block;
		width: 42%;
		height: 100%;
		background: var(--sc);
	}
</style>
