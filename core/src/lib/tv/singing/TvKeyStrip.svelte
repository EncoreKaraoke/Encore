<!-- ENC-NGTV-004 (next-gen tv.md §4 Singing, AT-TV-12): the duet key, each voice's mark and name, above the lyrics for
  the first ~3 s of a duet. It sits over the lyric box's top edge and takes no space from the lyrics. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import type { PersonView } from '$lib/party/types';
	import VoiceMark from './VoiceMark.svelte';

	let { singer, partner }: { singer: PersonView; partner: PersonView } = $props();
</script>

<div class="key" role="note" aria-label={t.tv.singing.key} data-key-strip>
	<span><VoiceMark person={singer} voice="a" /><bdi>{singer.firstName}</bdi></span>
	<span><VoiceMark person={partner} voice="b" /><bdi>{partner.firstName}</bdi></span>
</div>

<style>
	.key {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xl);
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-name) / var(--enc-font-line-height-tv-name)
			var(--enc-font-family-sign);
		color: var(--enc-color-text-primary);
		white-space: nowrap;
		--mark-size: 0.75em;
	}
	.key span {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
	}
</style>
