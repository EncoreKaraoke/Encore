<!-- C12 in the A-03 gallery (DS-25): every CheckRow state 02 C12 and H-04 §5 list. Lines are composed as H-04's
     toView composes them, from H-04 §8's sentences (the per-check keys land with H-04). -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C12', title: 'Host control strip', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import type { CheckView } from '$lib/party/types';
	import CheckRow from './CheckRow.svelte';

	const p = t.room.check;
	const admin = 'Ruth';
	const sound: CheckView = {
		id: 'sound',
		name: 'Sound plays on the TV',
		state: 'needs-you',
		line: 'Did you hear the test sound on the TV?',
		fix: { label: 'Play it again', action: 'sound.test' }
	};
	const test: CheckView = {
		id: 'test',
		name: 'A test song plays',
		state: 'not-ready',
		line: 'Play one short song to check lyrics and sound.',
		fix: { label: 'Play a test song', action: 'test.play' }
	};
	const make: CheckView = {
		id: 'make',
		name: 'Making new songs',
		state: 'not-ready',
		line: t.box.maker.phone,
		details: p.boxJob(`${admin}, the box's admin,`),
		fix: { label: p.ask(admin), action: 'admin.ask' }
	};
	const join: CheckView = {
		id: 'join',
		name: 'Phones can join',
		state: 'not-ready',
		line: "Phones can't open the party yet. The box's admin can switch it to the safe address.",
		details: p.boxJob(`${admin}, the box's admin,`),
		fix: { label: p.ask(admin), action: 'admin.ask' }
	};
	const tv: CheckView = {
		id: 'tv',
		name: 'The TV is connected',
		state: 'not-ready',
		line: "The TV isn't showing the party yet. Open 192.168.1.20:3000/tv on the TV, then pair it from Screens.",
		details: 'The TV has not opened its socket since the box started.',
		fix: { label: 'Pair the TV', action: 'tv.pair' }
	};

	const rows: { name: string; check: CheckView; canHideForRoom?: boolean; offline?: boolean }[] = [
		{
			name: 'ready',
			check: { id: 'tv', name: 'The TV is connected', state: 'ready', line: 'Living room TV is showing the party.' }
		},
		{ name: 'not-ready', check: test, canHideForRoom: true },
		{ name: 'details', check: tv },
		{ name: 'needs-you', check: sound },
		{ name: 'checking', check: { ...test, state: 'checking' } },
		{ name: 'box-guest', check: make },
		{ name: 'box-host', check: make, canHideForRoom: true },
		{ name: 'hard', check: join },
		{
			name: 'asked',
			check: { ...make, line: make.line + p.asked(admin, '21:40'), askedAdmin: { by: admin, at: '21:40' } }
		},
		{ name: 'hidden-mine', check: { ...make, line: p.hiddenMine + make.line, hiddenFor: 'me' } },
		{
			name: 'skipped',
			check: { ...make, line: p.skippedLine(make.line), hiddenFor: 'room' },
			canHideForRoom: true
		},
		{
			name: 'offline',
			check: { ...test, line: test.line + p.lastChecked('21:40'), lastChecked: '21:40' },
			canHideForRoom: true,
			offline: true
		},
		{
			name: 'tv-dropped',
			check: {
				...tv,
				line: 'The TV lost its connection. The line still works; reload the TV from Screens.',
				details: undefined,
				fix: { label: p.open('Screens'), action: 'screens.fix' }
			}
		},
		{ name: 'needs-you-offline', check: { ...sound, lastChecked: '21:40' }, offline: true }
	];
	const noop = () => {};
</script>

<div class="c12">
	{#each rows as r (r.name)}
		<ul class="case" role="list" data-case={r.name}>
			<CheckRow
				check={r.check}
				canHideForRoom={r.canHideForRoom ?? false}
				offline={r.offline}
				onfix={noop}
				onhide={noop}
				onask={noop}
			/>
		</ul>
	{/each}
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
