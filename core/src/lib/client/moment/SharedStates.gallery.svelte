<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C16', title: 'Shared states', surfaces: ['app'] };
</script>

<script lang="ts">
	// C16 put together: S-01's banner first in a moment column, S-04's skeleton as its body, and the 300 ms rule:
	// a load that ends sooner never shows a skeleton.
	import { t } from '$lib/copy';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import { useDelayed } from '$lib/components/enc/loading/useDelayed.svelte';
	import ConnectionBanner from '../state/ConnectionBanner.svelte';
	import MomentShell from './MomentShell.svelte';

	let pending = $state(true);
	const shown = useDelayed(() => pending);
</script>

{#snippet banner()}
	<ConnectionBanner connection="reconnecting" showFor="offline" inLine={true} onretry={() => {}} />
{/snippet}

<div class="demo" data-state="banner-and-skeleton">
	<MomentShell title={t.state.loading.night} banner={banner}>
		<div data-region="moment-skeleton"><SkeletonRows count={3} label={t.state.loading.night} /></div>
	</MomentShell>
</div>
<div data-state="delayed" data-shown={shown.current || undefined}>
	{#if shown.current}<SkeletonRows count={1} />{/if}
</div>

<style>
	.demo {
		height: calc(var(--enc-size-row) * 10);
		overflow: auto;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
	}
	.demo :global([data-region='moment']) {
		min-height: 100%;
	}
</style>
