<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'MomentShell', title: 'MomentShell', surfaces: ['app'] };
</script>

<script lang="ts">
	// MomentShell (02 C16) as S-02 error, S-03 not found, S-09 waking, S-11 full and a sign moment, each in a
	// phone-tall box so the pinned actions show where they sit.
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import MomentShell from './MomentShell.svelte';

	const ROOM = "Alex's living room";
</script>

{#snippet back()}<Button block>{t.state.backToRoom}</Button>{/snippet}
{#snippet full()}
	<Button block>{t.join.full.retry}</Button>
	<Button variant="quiet" block>{t.join.full.start}</Button>
{/snippet}

<div class="demos">
	<div class="demo" data-state="error">
		<MomentShell icon={Alert} tone="err" title={t.state.error.title} text={t.state.error.body} actions={back} />
	</div>
	<div class="demo" data-state="not-found">
		<MomentShell icon={Search} title={t.state.notFound.title} text={t.state.notFound.body} actions={back} />
	</div>
	<div class="demo" data-state="waking">
		<MomentShell spinner busyLabel={t.state.waking.sr} title={t.state.waking.title} text={t.state.waking.body} />
	</div>
	<div class="demo" data-state="full">
		<MomentShell icon={People} tone="late" title={t.join.full.title} text={t.join.full.body(20, ROOM)} actions={full} />
	</div>
	<div class="demo" data-state="sign">
		<MomentShell sign={t.state.ended.title} text={t.state.ended.byNoSongs('Alex')} actions={back} />
	</div>
</div>

<style>
	.demos {
		display: grid;
		gap: var(--enc-space-lg);
	}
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
