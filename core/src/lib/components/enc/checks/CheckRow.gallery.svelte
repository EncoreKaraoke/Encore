<!-- C12 in the A-03 gallery (DS-25): every CheckRow state 02 C12 and H-04 §5 list, then a CheckList of the six. Each
     row is a wire Check (03 D-13) run through H-04's own toView, so names, lines and fixes are what the phone shows.
     The host's playback strip is C1d's PlaybackRow, in its own section. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C12', title: 'Check rows', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import { CHECK_WORDS } from '$lib/copy/kit';
	import type { Check } from '$lib/contract';
	import type { CheckView } from '$lib/party/types';
	import { toView, type CheckContext } from '$lib/client/room/checks';
	import CheckList from './CheckList.svelte';
	import CheckRow from './CheckRow.svelte';

	const p = t.room.check;
	// Fixture data, not copy: the box's admin, the asker, the TV's address and the clock.
	const at = '2026-12-04T21:40:00';
	const sam = { singerId: 's-sam' };
	const ctx = (o: Partial<CheckContext> = {}): CheckContext => ({
		hiddenMine: () => false,
		tvDown: false,
		nameOf: () => 'Sam',
		boxAdmin: 'Ruth',
		...o
	});
	const wire = (id: Check['id'], state: Check['state'], o: Partial<Check> = {}): Check => ({
		id,
		name: id,
		state,
		line: '',
		box: id === 'join' || id === 'make' || id === 'space',
		lastChecked: at,
		...o
	});
	const tvFix = { label: p.tv.fix, action: 'tv.pair' } as const;
	const tv = wire('tv', 'not-ready', { line: p.tv.not('192.168.1.20:3000'), fix: tvFix });
	const sound = wire('sound', 'needs-you', { line: p.sound.not, fix: { label: p.sound.fix, action: 'sound.test' } });
	// #5275: the test song's row has no fix, only Skip for tonight.
	const test = wire('test', 'not-ready');
	const make = wire('make', 'not-ready', { line: p.make.not });
	const join = wire('join', 'not-ready');
	const asked = (admin: string | null) => ({ ...make, askedAdmin: { by: sam, at, admin } });

	const rows: { name: string; check: CheckView; canHideForRoom?: boolean; offline?: boolean }[] = [
		{ name: 'ready', check: toView(wire('tv', 'ready'), ctx()) },
		{ name: 'not-ready', check: toView(test, ctx()), canHideForRoom: true },
		{ name: 'details', check: toView(tv, ctx()) },
		{ name: 'needs-you', check: toView(sound, ctx()) },
		{ name: 'checking', check: toView({ ...test, state: 'checking' }, ctx()) },
		{ name: 'box-guest', check: toView(make, ctx()) },
		{ name: 'box-host', check: toView(make, ctx()), canHideForRoom: true },
		{ name: 'hard', check: toView(join, ctx()) },
		{ name: 'asked', check: toView(asked('Ruth'), ctx()) },
		{ name: 'hidden-mine', check: toView(make, ctx({ hiddenMine: () => true })) },
		{ name: 'skipped', check: toView({ ...make, hiddenForRoom: { by: sam, at } }, ctx()), canHideForRoom: true },
		{ name: 'offline', check: toView(test, ctx()), canHideForRoom: true, offline: true },
		{ name: 'tv-dropped', check: toView(tv, ctx({ tvDown: true })) },
		{ name: 'needs-you-offline', check: toView(sound, ctx()), offline: true },
		// DL-BLD-57: no admin login on the box, so the ask names no one.
		{ name: 'asked-anon', check: toView(asked(null), ctx({ boxAdmin: undefined })) }
	];
	// H-04 §3's list: the six in the phone's order, some ready and some to fix.
	const list = [wire('tv', 'ready'), sound, wire('join', 'ready'), make, wire('space', 'ready'), test].map((c) =>
		toView(c, ctx())
	);
	const noop = () => {};
</script>

<div class="c12">
	{#each rows as r (r.name)}
		<ul class="case" role="list" data-case={r.name}>
			<CheckRow
				check={r.check}
				words={CHECK_WORDS}
				canHideForRoom={r.canHideForRoom ?? false}
				offline={r.offline}
				onfix={noop}
				onhide={noop}
				onask={noop}
			/>
		</ul>
	{/each}
	<div data-case="list">
		<CheckList
			checks={list}
			words={CHECK_WORDS}
			canHideForRoom={(c) => c.id === 'test'}
			onfix={noop}
			onhide={noop}
			onask={noop}
		/>
	</div>
</div>

<style>
	.c12 {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.case {
		display: grid;
		margin: 0;
		padding: 0;
	}
</style>
