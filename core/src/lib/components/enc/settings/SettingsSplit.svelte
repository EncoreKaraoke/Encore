<!-- ENC-NGSET-013 (style guide §15, settings.md §2, NG-072): list and detail on the wide canvas. The page's list stays
  on the left of the centre column and the open row's page fills the right; under 64em one pane shows at a time.
  The rows are the caller's SettingsRows: the open one passes `current` and lights itself. -->
<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import Back from '../icons/Back.svelte';
	import { listStep, NARROW, ownsArrows } from './settings-split';

	let {
		label,
		open = null,
		deeper = null,
		onback,
		list,
		detail
	}: {
		/** The page's title: names the list (`nav`), and the narrow back that returns to it. */
		label: string;
		/** The open row's name, which names the right side; null leaves it blank. */
		open?: string | null;
		/** A page under the open one (a crate, a person, Password): one small back row naming it. */
		deeper?: { name: string; onback: () => void } | null;
		/** Back to the list, under 64em (its back row, or Esc). */
		onback: () => void;
		list: Snippet;
		detail?: Snippet;
	} = $props();

	let listEl = $state<HTMLElement>();
	let detailEl = $state<HTMLElement>();
	/** The row that opened the right side, so back can return focus to it. */
	let opener: HTMLElement | null = null;
	let was = { open: untrack(() => open), deep: untrack(() => deeper?.name ?? null) };

	const narrowBack = () => (deeper ? deeper.onback() : onback());

	/** The first control on screen in `root`, past its back rows (they come first only when nothing else is there). */
	function firstControl(root: HTMLElement | undefined) {
		if (!root) return null;
		const all = [
			...root.querySelectorAll<HTMLElement>(
				'a[href], button:not(:disabled), input:not(:disabled), [role="switch"], [tabindex="0"]'
			)
		].filter((el) => el.offsetParent !== null);
		return all.find((el) => !el.matches('.back, .dhd')) ?? all[0] ?? null;
	}

	// Focus follows the panes: opening (or going deeper) moves it to the right side's first control; going back
	// returns it to the row that opened it, or, under 64em where the list is hidden, to the parent page.
	$effect(() => {
		const now = { open, deep: deeper?.name ?? null };
		const prev = was;
		was = now;
		if (now.open === prev.open && now.deep === prev.deep) return;
		const forward = now.open !== null && (now.open !== prev.open || now.deep !== null);
		void tick().then(() => {
			if (forward) {
				firstControl(detailEl)?.focus();
				return;
			}
			const row = opener?.isConnected && opener.offsetParent ? opener : null;
			(row ?? firstControl(now.open ? detailEl : listEl))?.focus();
		});
	});

	function rememberOpener(e: MouseEvent | KeyboardEvent) {
		const a = (e.target as Element | null)?.closest<HTMLElement>('a[href]');
		if (a) opener = a;
	}

	function onListKey(e: KeyboardEvent) {
		if (e.key === 'Enter') rememberOpener(e);
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		// A text field, a slider and a segmented control's radios take the arrows themselves.
		if (ownsArrows(e.target as HTMLElement | null)) return;
		const next = listStep(listEl, document.activeElement, e.key === 'ArrowDown' ? 1 : -1);
		if (!next) return;
		e.preventDefault();
		next.focus();
	}

	function onWindowKey(e: KeyboardEvent) {
		if (e.key !== 'Escape' || e.defaultPrevented || open === null || !matchMedia(NARROW).matches) return;
		e.preventDefault();
		narrowBack();
	}
</script>

<svelte:window onkeydown={onWindowKey} />

<div class="split" class:w-det={open !== null} data-region="settings-split">
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<nav class="slist" aria-label={label} bind:this={listEl} onkeydown={onListKey} onclick={rememberOpener}>
		{@render list()}
	</nav>
	{#if open !== null}
		<section class="sdet" aria-label={deeper?.name ?? open} bind:this={detailEl}>
			<!-- Under 64em the right side is the whole page: one back row, to the list (or the parent page). -->
			<div class="bn">
				<button type="button" class="back" aria-label={deeper ? open : label} onclick={narrowBack}>
					<Back class="bi" aria-hidden="true" />
				</button>
				<h2>{deeper?.name ?? open}</h2>
			</div>
			{#if deeper}
				<button type="button" class="dhd" onclick={deeper.onback}>
					<Back class="bi" aria-hidden="true" /><b>{deeper.name}</b>
				</button>
			{/if}
			{@render detail?.()}
		</section>
	{:else}
		<!-- NG-072: nothing open is a quiet blank, never the first row opened by itself. -->
		<div class="sdet empty" aria-hidden="true"></div>
	{/if}
</div>

<style>
	.split {
		display: grid;
		grid-template-columns: minmax(17rem, 21rem) minmax(0, 1fr);
		gap: var(--enc-space-2xl);
		align-items: start;
		min-width: 0;
	}
	.slist {
		position: sticky;
		top: 0;
		min-width: 0;
	}
	.sdet {
		min-width: 0;
		padding-top: var(--enc-space-2xs);
		animation: in var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.sdet.empty {
		min-height: 1px;
		animation: none;
	}
	.bn {
		display: none;
	}
	.dhd,
	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		min-width: var(--enc-size-tap);
		margin: 0 0 var(--enc-space-sm) calc(-1 * var(--enc-space-xs));
		padding: 0 var(--enc-space-xs);
		border: 0;
		border-radius: var(--enc-radius-md);
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		cursor: pointer;
	}
	.dhd b {
		font-weight: var(--enc-font-weight-semibold);
	}
	.split :global(.bi) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	@keyframes in {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sdet {
			animation: none;
		}
	}
	/* Under 64em the column is too narrow for two: one pane at a time, with one header. */
	@media (width < 64em) {
		.split {
			grid-template-columns: minmax(0, 1fr);
		}
		.split.w-det .slist {
			display: none;
		}
		.split.w-det .bn {
			display: flex;
			align-items: center;
			gap: var(--enc-space-xs);
			margin-bottom: var(--enc-space-sm);
		}
		.bn .back {
			margin-bottom: 0;
		}
		.bn h2 {
			margin: 0;
			font-size: var(--enc-font-size-phone-title);
		}
		.dhd {
			display: none;
		}
	}
</style>
