<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'Disclosure', title: 'Disclosure patterns', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import ConnChip from './ConnChip.svelte';
	import CountdownChip from './CountdownChip.svelte';
	import DetailsRow from './DetailsRow.svelte';
	import InfoPop from './InfoPop.svelte';

	// A fixed two minutes from first draw, so each frame starts at 2:00.
	const expiresAt = Date.now() + 120_000;
</script>

<div class="disc" data-ui="enc">
	<!-- Catalogue copy standing in for the lean screens' own (AR-36); the parts carry no copy of their own. -->
	<p class="row"><InfoPop label={t.turn.sound.guide} text={t.turn.sound.guideHint} /></p>
	<p class="row"><InfoPop label={t.host.ctl.groupLocks} text={t.host.ctl.locksNote('Sam')} hover /></p>
	<div>
		<DetailsRow label={t.room.check.join.name}>
			{#snippet lead()}<Tag variant="warn" label={t.room.check.pill.notReady} />{/snippet}
			<p>{t.room.check.join.not}</p>
			<Button variant="quiet" size="mini">{t.state.tryAgain}</Button>
		</DetailsRow>
		<DetailsRow label={t.room.check.details} open>
			<p>{t.room.check.join.detail}</p>
		</DetailsRow>
	</div>
	<div class="row">
		<Button disabled disabledReason={t.song.report.pickFirst} reasonToast>{t.song.report.done}</Button>
		<Button variant="secondary" offline>{t.playlist.row.add}</Button>
	</div>
	<div class="row">
		<ConnChip offline />
		<CountdownChip expiresAt={expiresAt} />
	</div>
</div>

<style>
	.disc {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		margin: 0;
	}
	p {
		margin: 0;
	}
</style>
