<script lang="ts">
	// C14 QR block, phone (02 C14): the QR on a sign plate, the code as text beside it. The squares stay ink on paper:
	// never tinted, glowing or covered, except by the success and expired overlays (TV-18).
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/copy';
	import Check from '../icons/Check.svelte';
	import Clock from '../icons/Clock.svelte';
	import Restart from '../icons/Restart.svelte';
	import { QUIET_ZONE, qrShape, showCode } from './qr';

	interface QrBlockProps {
		url: string;
		code: string;
		address: string;
		state: 'default' | 'copied' | 'success' | 'expired' | 'loading' | 'error';
		caption?: string;
		waiting?: string;
		successLabel?: string;
		oncopy?: () => void;
		onnewcode?: () => void;
	}

	let { url, code, address, state, caption, waiting, successLabel, oncopy, onnewcode }: QrBlockProps = $props();

	const shown = $derived(showCode(code));
	const shape = $derived(state === 'loading' ? null : qrShape(url));
	const box = $derived(
		shape ? `${-QUIET_ZONE} ${-QUIET_ZONE} ${shape.size + 2 * QUIET_ZONE} ${shape.size + 2 * QUIET_ZONE}` : ''
	);
</script>

<div class="qrb {state}">
	{#if shape}
		<div class="plate" role="img" aria-label={t.qr.alt(shown)}>
			<svg class="qr" viewBox={box} aria-hidden="true"><path d={shape.d} /></svg>
			{#if state === 'success'}
				<span class="ovl" aria-hidden="true"><Check />{caption ? t.song.add.done : t.qr.joined}</span>
			{:else if state === 'expired'}
				<span class="ovl" aria-hidden="true"><Clock />{t.qr.expired}</span>
			{/if}
		</div>
	{:else}
		<div class="plate" aria-hidden="true"><span class="skel"></span></div>
	{/if}

	<div class="text">
		{#if caption}<p class="caption">{caption}</p>{/if}
		{#if state === 'loading'}
			<span class="skel line" aria-hidden="true"></span>
			<p class="stat" role="status"><span class="spin" aria-hidden="true"></span>{t.qr.making}</p>
		{:else}
			{#if state === 'expired'}
				<span class="code struck"
					><span aria-hidden="true">{shown}</span><span class="vh">{t.qr.expiredCode(shown)}</span></span
				>
			{:else}
				<span class="code">{shown}</span>
				{#if address}
					{@const cut = address.indexOf('/')}
					<!-- The path in the primary ink, as the prototype's `.url b`: the part that tells one room from another. -->
					<p class="url">
						{#if cut > 0}{address.slice(0, cut)}<b>{address.slice(cut)}</b>{:else}{address}{/if}
					</p>
				{/if}
			{/if}
			{#if state === 'default' || state === 'error'}
				<!-- The prototype's `btn-ghost mini`. -->
				{#if oncopy}<Button variant="secondary" size="mini" onclick={oncopy}>{t.qr.copy}</Button>{/if}
				{#if waiting && state === 'default'}
					<p class="stat"><span class="spin" aria-hidden="true"></span>{waiting}</p>
				{/if}
			{:else if state === 'copied'}
				<Button variant="ok" size="mini" onclick={oncopy}><Check />{t.qr.copied}</Button>
				<span class="vh" role="status">{t.qr.copied}</span>
			{:else if state === 'success'}
				<p class="stat ok" role="status">
					<Check />{successLabel ?? (caption ? t.song.add.done : t.qr.joined)}
				</p>
			{:else if state === 'expired'}
				<p class="vh" role="status">{t.qr.expired}</p>
				{#if onnewcode}<Button variant="quiet" size="tap" onclick={onnewcode}><Restart />{t.qr.newCode}</Button>{/if}
			{/if}
		{/if}
	</div>
</div>

<style>
	.qrb {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.plate {
		position: relative;
		flex: none;
		box-sizing: border-box;
		width: var(--enc-size-tile);
		max-width: 100%;
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-tube) solid var(--enc-color-sign-cyan-glow);
		background: var(--enc-color-surface-base);
		--enc-glow-color: var(--enc-color-sign-cyan-glow);
		box-shadow:
			var(--enc-glow-md),
			inset var(--enc-glow-sm);
	}
	/* The plate hangs from two pins, as the prototypes' `.qrplate`. */
	.plate::before,
	.plate::after {
		content: '';
		position: absolute;
		top: calc(var(--enc-space-2xs) * -1);
		width: var(--enc-space-sm);
		height: var(--enc-space-sm);
		border-radius: 50%;
		background: var(--enc-color-border-strong);
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-bg);
	}
	.plate::before {
		left: 18%;
	}
	.plate::after {
		right: 18%;
	}
	.qr {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 1;
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-text-primary);
	}
	.qr path {
		fill: var(--enc-color-text-on-paper);
	}
	.ovl {
		position: absolute;
		inset: var(--enc-space-sm);
		display: grid;
		place-items: center;
		align-content: center;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-xs);
		border-radius: var(--enc-radius-xs);
		text-align: center;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		line-height: 1.1;
	}
	.ovl :global(svg) {
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
	}
	.success .plate {
		border-color: var(--enc-color-status-ok-fg);
		--enc-glow-color: var(--enc-color-status-ok-fg);
		animation: flicker-on var(--enc-motion-duration-ui) steps(1) both;
	}
	.success .ovl {
		background: var(--enc-color-status-ok-plate);
		color: var(--enc-color-status-ok-fg);
	}
	.expired .plate,
	.loading .plate,
	.error .plate {
		border-color: var(--enc-color-sign-cyan-dim);
		box-shadow: none;
	}
	.expired .ovl {
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-primary);
	}
	.expired .ovl :global(svg) {
		color: var(--enc-color-text-secondary);
	}
	.skel {
		display: block;
		aspect-ratio: 1;
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-surface-shimmer);
	}
	.text {
		/* No min-width: 0, so a code too wide to sit beside the QR wraps the column under it (02 C14 at 130 %). */
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.2);
		display: grid;
		gap: var(--enc-space-xs);
		justify-items: start;
	}
	.caption,
	.url,
	.stat {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.url {
		overflow-wrap: anywhere;
	}
	.url b {
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
	}
	.code {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-variant-numeric: tabular-nums;
		letter-spacing: var(--enc-font-tracking-caps);
		line-height: 1;
		color: var(--enc-color-text-primary);
		white-space: nowrap;
	}
	.struck {
		color: var(--enc-color-text-dim);
		text-decoration: line-through;
		text-decoration-thickness: var(--enc-border-tube);
	}
	.skel.line {
		width: calc(var(--enc-size-tile-rail) * 0.9);
		aspect-ratio: auto;
		height: var(--enc-font-size-phone-heading);
	}
	.stat {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
	}
	.stat.ok {
		color: var(--enc-color-status-ok-fg);
		font-weight: var(--enc-font-weight-semibold);
	}
	.stat :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.spin {
		flex: none;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		box-sizing: border-box;
		border-radius: 50%;
		border: var(--enc-border-tube) solid var(--enc-color-accent-add);
		border-right-color: transparent;
		animation: spin var(--enc-motion-duration-spin) linear infinite;
	}
	@keyframes flicker-on {
		0% {
			opacity: 0.1;
		}
		8% {
			opacity: 1;
		}
		12% {
			opacity: 0.2;
		}
		20% {
			opacity: 1;
		}
		24% {
			opacity: 0.4;
		}
		30%,
		100% {
			opacity: 1;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
</style>
