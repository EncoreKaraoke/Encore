<!-- 00-shell §6 ErrorLine (R4B-05): a worker's error, full width in mono, clamped to two lines. "Show the whole error"
  appears only when the clamp actually cut it, and opens it in place; "Show less" clamps it again. -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';

	let { id, text }: { id: string; text: string } = $props();

	let el = $state<HTMLElement>();
	let whole = $state(false);
	let cut = $state(false);

	$effect(() => {
		if (!el || whole) return;
		void text;
		const measure = () => (cut = el!.scrollHeight > el!.clientHeight + 1);
		measure();
		const seen = new ResizeObserver(measure);
		seen.observe(el);
		return () => seen.disconnect();
	});
</script>

<div class="err">
	<code bind:this={el} id={id} class:whole={whole}>{text}</code>
	{#if cut}
		<button type="button" class="more" aria-controls={id} aria-expanded={whole} onclick={() => (whole = !whole)}
			>{whole ? t.admin.parts.errorLine.less : t.admin.parts.errorLine.more}</button
		>
	{/if}
</div>

<style>
	.err {
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	code {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-status-error-fg);
		/* A trace keeps its own lines (§11). */
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	code.whole {
		display: block;
		-webkit-line-clamp: unset;
		line-clamp: none;
	}
	.more {
		justify-self: start;
		min-block-size: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: underline;
		cursor: pointer;
	}
</style>
