<!-- ENC-NGSH-003 (shell.md §2 and §4, rules.md NG-037 rule 3, AT-SH-05): the You're up banner. When your turn starts,
  it slides down over the top of whatever tab you're on, opaque and full width, for at most 5 s, and never settles into
  the mini-player. The whole banner is one link, to Now in your turn's state (rule 6, ENC-NGNOW-004 #5906). A turn
  told up after the song playing (#6237) is told here once that song nears its end (`upAfterLeft`), as Now's card
  turns "You're up after this". -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { playheadSec } from '$lib/playhead';
	import { upAfterLeft } from '$lib/client/now/now-turn';
	import { youUp } from '$lib/client/shell/session';
	import { openSinging } from '$lib/client/shell/history.svelte';
	import { hideUpBanner, upBanner } from './up-banner.svelte';

	const turnId = $derived(upBanner.turnId);
	// Where it points open (a tap, the pill, a link), or your turn's screen: it goes.
	$effect(() => {
		if (turnId && (page.url.pathname === '/now' || page.url.pathname === '/turn')) hideUpBanner();
	});

	// Up after this (#6237): a tick a second while told, and the telling once the song playing nears its end.
	let tellMs = $state(party.serverNow());
	$effect(() => {
		if (!party.me?.upAfter) return;
		const id = setInterval(() => (tellMs = party.serverNow()), 1000);
		return () => clearInterval(id);
	});
	const upAfterTurn = $derived.by(() => {
		const told = party.me?.upAfter;
		const n = party.now;
		if (!told || !n) return null;
		return upAfterLeft(told, n, n.durationSec - playheadSec(n, tellMs)) === null ? null : told.turnId;
	});
	$effect(() => {
		const id = upAfterTurn;
		if (id) untrack(() => youUp(id));
	});
	const onStage = $derived(!!turnId && party.now?.turnId === turnId ? party.now : null);
	const songId = $derived(onStage?.songId ?? (turnId ? party.turns.get(turnId)?.songId : undefined));
	const title = $derived((songId && party.songView(songId)?.title) || '');

	// The intro's count to its own start (D-37's `introUntil`), on core's clock, while the banner shows.
	let nowMs = $state(party.serverNow());
	$effect(() => {
		if (!turnId) return;
		nowMs = party.serverNow();
		const id = setInterval(() => (nowMs = party.serverNow()), 1000);
		return () => clearInterval(id);
	});
	const introUntil = $derived(onStage?.state === 'intro' ? onStage.introUntil : undefined);
	const sec = $derived(introUntil ? Math.max(0, Math.ceil((Date.parse(introUntil) - nowMs) / 1000)) : undefined);
	// Your song already playing: the tap opens the Singing sheet, as the mini-player's row does, while Now has no
	// lyrics (#6264).
	const singing = $derived(!!onStage && onStage.state !== 'intro' && onStage.state !== 'failed');
	function tap(e: MouseEvent): void {
		hideUpBanner();
		if (!singing) return;
		e.preventDefault();
		openSinging();
	}
</script>

<div class="slot" role="status">
	{#if turnId}
		<a
			class="upbanner"
			href={resolve('/now')}
			aria-label={`${t.turn.up.label}. ${t.nowbar.openNow}`}
			data-region="up-banner"
			onclick={tap}
		>
			<b>{t.turn.up.label}</b>
			{#if title}<span class="line">{t.nowbar.upBanner(title, sec)}</span>{/if}
		</a>
	{/if}
</div>

<style>
	/* The prototype's `.upbanner`: the bar's fill with the pink tube along its foot, tall enough to cover the tab's
	   header row: over the dock (40) and the sheets (50), under the toasts. */
	.upbanner {
		position: fixed;
		inset: 0 0 auto;
		z-index: 60;
		display: flex;
		flex-wrap: wrap;
		align-content: center;
		align-items: baseline;
		column-gap: var(--enc-space-sm);
		min-height: calc(env(safe-area-inset-top) + var(--enc-size-upbanner));
		padding: calc(env(safe-area-inset-top) + var(--enc-space-sm)) var(--enc-space-base) var(--enc-space-sm);
		border-bottom: var(--enc-border-tube-lit) solid var(--enc-color-accent-primary);
		border-radius: 0 0 var(--enc-radius-md) var(--enc-radius-md);
		background: var(--enc-color-surface-bar);
		color: var(--enc-color-text-primary);
		text-decoration: none;
		--enc-glow-color: var(--enc-color-accent-primary);
		box-shadow: var(--enc-glow-md), var(--enc-depth-toast);
		animation: down var(--enc-motion-duration-sheet) var(--enc-motion-easing-out) both;
	}
	b {
		color: var(--enc-color-accent-primary-tube);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: inherit;
	}
	.line {
		color: var(--enc-color-text-secondary);
	}
	.upbanner:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: calc(-1 * var(--enc-border-tube-pressed));
	}
	@keyframes down {
		from {
			transform: translateY(-100%);
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.upbanner {
			animation: none;
		}
	}
</style>
