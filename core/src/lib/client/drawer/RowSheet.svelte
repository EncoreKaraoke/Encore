<!-- H-07 §3-§5: one row of The line as a sheet, from the deep link `/line?row=<turnId>`, on ResponsiveSheet (C9): the
  song, its singers and its place; Play next, Remove from line and Remove {name} from the room, as H-06's `canFor`
  allows; locked person removal is a "Locked" button that opens C-24. `turn: null` is the gone state. -->
<script lang="ts">
	import type { PersonView, TurnView } from '$lib/party/types';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/copy';
	import type { RowCan } from './line';

	interface Props {
		open: boolean;
		turn: TurnView | null;
		/** Its place among the waiting turns, 1 first. */
		place: number;
		/** The first place Play next can reach: one behind an On deck row that keeps its place (#5311). */
		first?: number;
		can: RowCan;
		meId?: string;
		onplaynext: () => void;
		onremove: () => void;
		onremoveperson: () => void;
		/** Opens C-24 for the locked person removal. */
		onlocked: () => void;
		onclose: () => void;
	}
	let {
		open = $bindable(),
		turn,
		place,
		first = 1,
		can,
		meId,
		onplaynext,
		onremove,
		onremoveperson,
		onlocked,
		onclose
	}: Props = $props();

	const names = $derived(
		turn ? (turn.partner ? t.cheer.names(turn.singer.firstName, turn.partner.firstName) : turn.singer.firstName) : ''
	);
	// A turn picking another song (or failed) yields its place, so it has no Play next (§11, D-11).
	const yields = $derived(turn?.status === 'picking' || turn?.status === 'failed');
	const you = (p: PersonView) => p.id === meId;
</script>

{#if turn}
	<ResponsiveSheet bind:open={open} title={turn.song.title} subtitle={names} data-region="row-sheet" onclose={onclose}>
		<div class="body">
			<p class="who">
				<SingerChip person={turn.singer} size="md" you={you(turn.singer)} showHost />
				{#if turn.partner}<SingerChip person={turn.partner} size="md" you={you(turn.partner)} showHost />{/if}
				<span class="place">{t.line.sheetPlace(place)}</span>
			</p>
			<div class="acts">
				{#if can.playNext === 'yes' && !yields}
					<Button
						variant="secondary"
						size="action"
						block
						disabled={place <= first}
						disabledReason={t.line.sheetFirst}
						onclick={onplaynext}>{t.line.menuPlayNext}</Button
					>
				{/if}
				{#if can.remove === 'yes'}
					<Button variant="danger" size="action" block onclick={onremove}>{t.line.sheetRemove}</Button>
				{/if}
				{#if can.removePerson === 'yes'}
					<Button
						variant="quiet"
						size="action"
						block
						aria-label={t.line.sheetRemovePersonAria(turn.singer.firstName)}
						onclick={onremoveperson}>{t.line.sheetRemovePerson}</Button
					>
				{:else if can.removePerson === 'locked'}
					<Button
						variant="quiet"
						size="action"
						block
						aria-label={t.line.sheetRemovePersonAria(turn.singer.firstName)}
						onclick={onlocked}
						>{t.line.sheetRemovePerson}
						<Tag label={t.host.locked.tag} icon={Lock} /></Button
					>
				{/if}
			</div>
			<!-- Lean: only your own song keeps a note. -->
			{#if turn.mine}<p class="note">{t.line.sheetOwn}</p>{/if}
		</div>
	</ResponsiveSheet>
{:else}
	<ResponsiveSheet bind:open={open} title={t.line.sheetGone} data-region="row-sheet" onclose={onclose}>
		{#snippet footer()}
			<SheetActions primary={{ variant: 'secondary', label: t.line.sheetBack, onclick: onclose }} />
		{/snippet}
	</ResponsiveSheet>
{/if}

<style>
	.body {
		display: grid;
		gap: var(--enc-space-md);
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
	}
	.place,
	.note {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.acts {
		display: grid;
		gap: var(--enc-space-xs);
	}
</style>
