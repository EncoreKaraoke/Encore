<!-- C-SHELF-01: in place of the shelves that didn't load, the line and a quiet Try again (prototype app.js:372).
  The shelves that did load stay above it. ENC-NGSH-004 (room-loading): one muted line, "Couldn't load · Try again",
  its Try again an underlined link-weight button. -->
<script lang="ts">
	import { SEP } from '$lib/text/dots';

	let { message, retry, onretry }: { message: string; retry: string; onretry: () => void } = $props();
</script>

<p class="line" role="status">
	<span>{message}{SEP}</span><button type="button" class="retry" onclick={onretry}>{retry}</button>
</p>

<style>
	.line {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		line-height: var(--enc-font-line-height-body);
		color: var(--enc-color-text-secondary);
	}
	/* Link weight, its 44 px target reaching past the line by padding that the negative margin takes back. */
	.retry {
		display: inline-block;
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		padding-inline: 0;
		border: 0;
		background: none;
		font: inherit;
		color: var(--enc-color-text-primary);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
</style>
