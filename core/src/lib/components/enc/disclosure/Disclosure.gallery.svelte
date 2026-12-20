<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'Disclosure', title: 'Disclosure patterns', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import Tag from '../tag/Tag.svelte';
	import Wifi from '../icons/Wifi.svelte';
	import CountdownChip from './CountdownChip.svelte';
	import InfoPop from './InfoPop.svelte';

	// A fixed two minutes from first draw, so each frame starts at 2:00.
	const expiresAt = Date.now() + 120_000;
</script>

<div class="disc">
	<!-- Catalogue copy standing in for the lean screens' own (AR-36); the parts carry no copy of their own. -->
	<p class="row"><InfoPop label={t.turn.sound.guide} text={t.turn.sound.guideHint} /></p>
	<!-- InfoPop's `hover` and DetailsRow are admin-only (A-16, A-23): they are in AdminParts, in admin copy (#5119). -->
	<div class="row">
		<Button disabled disabledReason={t.song.report.pickFirst} reasonToast>{t.room.addScreen.done}</Button>
		<Button variant="secondary" offline>{t.playlist.row.add}</Button>
	</div>
	<div class="row">
		<Tag variant="warn" icon={Wifi} label={t.state.conn.chip} />
		<CountdownChip expiresAt={expiresAt} label={t.state.expiresIn} />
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
