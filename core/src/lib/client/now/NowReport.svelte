<!-- ENC-NGNOW-007 (now.md now-b-sing, now-report; AT-NOW-14): Now's "Report a problem" row, on the phone while you
  sing and in Now in place. It pushes the report page for the song on stage (`openReport(…, 'now')`). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { openReport } from '$lib/client/shell/history.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
</script>

{#if party.now}
	{@const song = party.now.songId}
	<button type="button" class="report" onclick={() => openReport(song, 'now')}>
		<span>{t.song.page.report}</span><Back aria-hidden="true" />
	</button>
{/if}

<style>
	.report {
		appearance: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		cursor: pointer;
	}
	.report :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(180deg);
		color: var(--enc-color-text-secondary);
	}
</style>
