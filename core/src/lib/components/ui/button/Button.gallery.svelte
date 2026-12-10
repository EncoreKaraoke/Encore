<!-- C8 in the A-03 gallery (DS-25): every Encore variant and size, and each state 02 C8 lists. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C8', title: 'Buttons', surfaces: ['app'] };
</script>

<script lang="ts">
	import { Button, type EncButtonVariant } from './index';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import { t } from '$lib/copy';

	const variants: EncButtonVariant[] = ['primary', 'secondary', 'quiet', 'add', 'ok', 'danger'];
	// Real catalogue lines (AR-35): a short verb, the Add pair, a reason and the longest turn label.
	const g = {
		label: t.turn.imReady,
		add: t.playlist.row.add,
		loading: t.playlist.addAll.adding,
		done: t.song.add.done,
		reason: t.playlist.row.cantAdd,
		long: t.turn.notReady
	};
</script>

<!-- Layout in scoped CSS, not utilities: this folder is scanned for every route's stylesheet. -->
<div class="c8" data-c8>
	<div class="row" data-row="variants">
		{#each variants as variant (variant)}
			<Button variant={variant} data-variant={variant}><Mic />{g.label}</Button>
		{/each}
	</div>
	<div class="row" data-row="sizes">
		<Button size="action" data-size="action">{g.label}</Button>
		<Button size="tall" data-size="tall">{g.label}</Button>
		<Button variant="secondary" size="tap" data-size="tap">{g.label}</Button>
		<Button variant="add" size="icon" data-size="icon" aria-label={g.add}><Plus /></Button>
	</div>
	<!-- The 44 px row of small controls (Singing's Key and guide, a row's Try again): quiet and secondary are the pairs
	  most screens use with mini, then ok, primary and danger. -->
	<div class="row" data-row="mini">
		<Button variant="quiet" size="mini" data-size="mini">{t.turn.singing.keyGuide}</Button>
		<Button variant="secondary" size="mini" data-size="mini">{t.state.tryAgain}</Button>
		<Button variant="ok" size="mini" data-size="mini">{t.turn.singing.keepGoing}</Button>
		<Button variant="primary" size="mini" data-size="mini">{t.song.addAnyway}</Button>
		<Button variant="danger" size="mini" data-size="mini">{t.turn.letOthers}</Button>
	</div>
	<div class="col" data-row="states">
		<Button block data-state="block">{g.label}</Button>
		<Button block loading loadingLabel={g.loading} data-state="loading">{g.add}</Button>
		<Button variant="add" block done doneLabel={g.done} data-state="done">{g.add}</Button>
		<Button block disabled disabledReason={g.reason} data-state="disabled">{g.label}</Button>
		<Button variant="secondary" href="#C8" data-state="link">{g.label}</Button>
		<Button block data-state="long">{g.long}</Button>
	</div>
</div>

<style>
	.c8,
	.col {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
	}
</style>
