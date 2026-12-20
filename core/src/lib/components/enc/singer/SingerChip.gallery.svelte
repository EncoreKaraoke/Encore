<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C7', title: 'Singer chip and bubbles', surfaces: ['app'] };
</script>

<script lang="ts">
	// Every C7 state (02 C7): default, you, host, away, truncated in a tight row, large, the blank preview, three
	// sizes, and bubble stacks with and without "+ n more". Sample people, not UI copy.
	import type { Slot } from '$lib/contract';
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import SingerBubbles from './SingerBubbles.svelte';
	import SingerChip from './SingerChip.svelte';

	const person = (name: string, slot: Slot, extra: Partial<PersonView> = {}): PersonView => ({
		id: `${name}-${slot}`,
		name,
		firstName: name.split(/[\s-]/)[0]!,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-03T20:00:00Z',
		sungTonight: 0,
		...extra
	});
	const theo = person('Theo', 6);
	const crowd = ['Theo', 'Jo', 'Priya', 'Sam', 'Mina', 'Alex', 'Ravi', 'Lea', 'Kai', 'Noor', 'Ana'].map((n, i) =>
		person(n, ((i % 10) + 1) as Slot)
	);
</script>

<div class="row" data-state="default">
	<SingerChip person={theo} size="md" />
	<SingerChip person={person('Jo', 2)} size="md" />
	<SingerChip person={person('Priya', 5)} size="md" />
</div>
<div class="row" data-state="you"><SingerChip person={person('Sam', 1)} size="md" you /></div>
<div class="row" data-state="host">
	<SingerChip person={person('Alex', 10, { isHost: true })} size="md" showHost />
</div>
<div class="row" data-state="away"><SingerChip person={person('Mina', 8, { away: true })} size="md" /></div>
<div class="row tight" data-state="truncate">
	<SingerChip person={person('Bartholomew-Jane', 9)} size="md" truncate />
</div>
<div class="row" data-state="large"><SingerChip person={person('Sam', 1)} size="lg" /></div>
<!-- The blank preview reads no name (#5195): G-01 draws it under the field, whose label names it, so it shows here
	beside that label, as DS-06 keeps a colour beside a name. -->
<div class="row" data-state="blank">
	<span>{t.join.name.label}</span>
	<SingerChip person={person('', 4)} size="md" blank />
</div>
<div class="row" data-state="sizes">
	<SingerChip person={theo} size="sm" />
	<SingerChip person={theo} size="md" />
	<SingerChip person={theo} size="lg" />
</div>
<div class="row" data-state="bubbles"><SingerBubbles people={crowd.slice(0, 4)} moreLabel={t.singer.more} /></div>
<div class="row" data-state="bubbles-more"><SingerBubbles people={crowd} count={14} moreLabel={t.singer.more} /></div>

<style>
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		margin-block: var(--enc-space-md);
	}
	.tight {
		max-width: var(--enc-size-tile);
	}
</style>
