<!-- G-35 §3's lyric preview: one line in the sign face, × 1.35 with Bigger lyrics on. Decorative: the switch above
  says the setting, so it is hidden from assistive tech. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import Music from '$lib/components/enc/icons/Music.svelte';

	let { big }: { big: boolean } = $props();
</script>

<div class="preview" class:big={big} data-region="lyric-preview" aria-hidden="true">
	<span class="cap"><Music />{t.you.phone.preview}</span>
	<span class="line">{t.room.tvPreview.lines[0]}</span>
</div>

<style>
	.preview {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-lg);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-lg);
		background: var(--enc-color-surface-sunken);
	}
	.cap {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	.cap :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.line {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		overflow-wrap: anywhere;
	}
	.big .line {
		font-size: calc(var(--enc-font-size-phone-title) * 1.35);
	}
</style>
