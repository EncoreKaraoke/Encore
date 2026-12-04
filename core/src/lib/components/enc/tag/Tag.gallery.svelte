<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'Tag', title: 'Tag', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Tag from './Tag.svelte';
</script>

<div class="tags" data-ui="enc">
	<Tag variant="ok" icon={Check} label={t.chips.tag.ready} />
	<Tag variant="warn" icon={Clock} label={t.song.tag.prep} />
	<Tag variant="info" icon={Pause} label={t.song.tag.held} />
	<Tag variant="no" icon={Close} label={t.song.tag.cant} />
	<Tag icon={Duet} label={t.song.tag.duet} />
	<Tag label={t.chips.tag.hidden} />
	<Tag label={t.song.tag.sung(3)} />
	<Tag variant="host" icon={Host} label={t.chips.tag.pickedBy('Alex')} />
</div>

<style>
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
</style>
