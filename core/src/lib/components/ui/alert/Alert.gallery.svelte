<!-- 02 C12 Alert plates in the A-03 gallery (DS-25): the three Encore variants, icon and word on each. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'AlertPlates', title: 'Alert plates', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import { Alert, AlertDescription, AlertTitle } from './index';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
</script>

<!-- Layout in scoped CSS, not utilities: this folder is scanned for every route's stylesheet. -->
<div class="plates">
	<Alert variant="error" data-case="error">
		<AlertIcon aria-hidden="true" />
		<AlertTitle>{t.join.code.wrongTitle}</AlertTitle>
		<AlertDescription>{t.join.code.wrongBody}</AlertDescription>
	</Alert>
	<!-- Each plate's copy is a screen's own for that variant: G-01's name clash (warn), G-10's report sent (ok). -->
	<Alert variant="warn" role="status" data-case="warn">
		<Info aria-hidden="true" />
		<AlertTitle>{t.join.name.clashTitle('Priya')}</AlertTitle>
		<AlertDescription>{t.join.name.clashBody('Priya')}</AlertDescription>
	</Alert>
	<Alert variant="ok" role="status" data-case="ok">
		<Check aria-hidden="true" />
		<AlertTitle>{t.song.report.sentLead}</AlertTitle>
	</Alert>
	<!-- The neutral plate, no variant: the reconnecting line. -->
	<Alert role="status" data-case="neutral">
		<Info aria-hidden="true" />
		<AlertTitle>{t.state.offlineLine}</AlertTitle>
	</Alert>
</div>

<style>
	.plates {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
