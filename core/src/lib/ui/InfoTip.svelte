<script lang="ts">
	/* THE INFO MARK (#1468): a sentence a first-time guest may want, behind an (i) they open. A native disclosure, so it
	   needs no script, and its name IS the sentence, so a screen reader hears it without opening it. */
	import Icon from './Icon.svelte';

	let { text }: { text: string } = $props();
</script>

<details class="info-tip">
	<summary aria-label={text}><Icon name="info" /></summary>
	<p>{text}</p>
</details>

<style>
	/* Closed, the mark sits in its line; open, the sentence takes a line of its own under it. */
	.info-tip {
		display: inline-block;
		vertical-align: middle;
	}
	.info-tip[open] {
		display: block;
		flex-basis: 100%;
	}
	/* The mark is small, its tap box is the floor. */
	summary {
		display: grid;
		place-items: center;
		min-width: var(--tap);
		min-height: var(--tap);
		margin: calc((var(--tap) - 1.25em) / -2);
		color: var(--ink-dim);
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	p {
		margin: var(--space-2xs) 0 0;
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
	}
</style>
