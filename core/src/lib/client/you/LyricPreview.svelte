<!-- ENC-NGSET-011 (settings.md `profile-lyrics`): Bigger lyrics' preview, opened under its row while it is on: one
  line in the sign face at Bigger lyrics' × 1.35. Decorative: the switch above says the setting, so it is hidden from
  assistive tech. -->
<script lang="ts">
	import { slide } from 'svelte/transition';
	import { t } from '$lib/copy';
	import { motion } from '$lib/design/motion';
</script>

<p class="preview" data-region="lyric-preview" aria-hidden="true" transition:slide={{ duration: motion.ms('tap') }}>
	{t.room.tvPreview.lines[0]}
</p>

<style>
	.preview {
		margin: 0;
		padding: 0 var(--enc-space-base) var(--enc-space-base);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: calc(var(--enc-font-size-phone-title) * 1.35);
		line-height: var(--enc-font-line-height-snug);
		color: var(--enc-color-accent-primary);
		overflow-wrap: anywhere;
	}
</style>
