<!-- ENC-NGW-006 (r6 `spot-shelf-none`): Ready now with none of the list ready, on the canvas, as the warn plate with
  Show all at its end, in place of the phone's empty card. -->
<script lang="ts">
	import { t } from '$lib/copy';

	let { onshowall }: { onshowall: () => void } = $props();
</script>

<div class="plate" data-region="browse-empty">
	<p><b>{t.browse.noneReady.title}</b></p>
	<button type="button" class="lnk" onclick={onshowall}>{t.browse.noneReady.action}</button>
</div>

<style>
	/* Discover's warn plate (app.css `.warnplate`), Show all a link at its end. */
	.plate {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-text-primary);
	}
	p {
		margin: 0;
	}
	/* A 44 px tap whose padding the negative margins take back, so the link sits on the text's line. */
	.lnk {
		appearance: none;
		padding: calc((var(--enc-size-tap-min) - 1lh) / 2) 0;
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
</style>
