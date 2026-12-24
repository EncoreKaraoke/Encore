<!-- ENC-NGW-001 (wide.md §4 Panes, AT-W-02): while the Line is folded, the line as one bar under the search row, a
  segment a turn and a gap a round, your own lit and labelled by their place. It repeats the Line, so it shows only
  while the Line is folded. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { roundMarkersOf } from '$lib/party/phone-view';
	import { fullLineOf } from '$lib/client/drawer/line';
	import { tonightOf } from './tonight';

	const ids = $derived(fullLineOf(party.lineOrder, party.turns));
	const markers = $derived(
		roundMarkersOf(
			ids.map((id) => {
				const turn = party.turns.get(id);
				return { id, singerId: turn?.singer.singerId ?? '', partnerId: turn?.partner?.singerId ?? null };
			}),
			{
				order: party.room?.settings?.queueOrder,
				stageSingerIds: [party.now?.singer.singerId, party.now?.partner?.singerId].filter((x): x is string => !!x)
			}
		)
	);
	const rounds = $derived(
		tonightOf(
			ids.map((id) => !!party.turns.get(id)?.mine),
			markers
		)
	);
	const places = $derived(rounds.flat().flatMap((s) => (s.mine ? [s.place] : [])));
</script>

{#if rounds.length}
	<section class="tonight" data-region="tonight">
		<h2>{t.room.sheet.tonight}</h2>
		<div class="bar" role="img" aria-label={t.wide.tonightSr(places)}>
			{#each rounds as round, r (r)}
				<div class="round" style:--n={round.length}>
					{#each round as seg (seg.place)}
						<span class="seg" class:mine={seg.mine} data-place={seg.place}>
							{#if seg.mine}<span class="lb">{seg.place}</span>{/if}
						</span>
					{/each}
				</div>
			{/each}
		</div>
	</section>
{/if}

<style>
	.tonight {
		margin-top: var(--enc-space-md);
	}
	h2 {
		margin: 0 0 var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	.bar {
		display: flex;
		gap: var(--enc-space-sm);
		padding-bottom: var(--enc-space-lg);
	}
	.round {
		flex: var(--n, 1) 1 0;
		display: flex;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.seg {
		position: relative;
		flex: 1 1 0;
		min-width: 0;
		height: 1.125rem;
	}
	/* The fill is its own layer, so the place under it sits on the page, not on the segment's tube. */
	.seg::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-raised);
	}
	.seg.mine::before {
		background: var(--enc-color-accent-primary-tube);
	}
	.lb {
		position: absolute;
		top: calc(100% + var(--enc-space-2xs));
		right: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
</style>
