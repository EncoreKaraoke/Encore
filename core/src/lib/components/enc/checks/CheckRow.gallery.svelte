<!-- C12 in the A-03 gallery (DS-25): every CheckRow state 02 C12 and H-04 §5 list. Lines are composed as H-04's
     toView composes them (lean, #3548): the pill is the status, a line only says what's wrong, and the reason opens
     under the row head. -->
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
		line: p.sound.not,
		fix: { label: 'Play it again', action: 'sound.test' }
	};
	const test: CheckView = {
		id: 'test',
		name: 'A test song plays',
		state: 'not-ready',
		line: '',
		fix: { label: 'Play a test song', action: 'test.play' }
	};
	const make: CheckView = {
		id: 'make',
		name: 'Making new songs',
		state: 'not-ready',
		line: p.make.not,
		details: p.make.detail,
		fix: { label: p.ask(admin), action: 'admin.ask' }
	};
	const join: CheckView = {
		id: 'join',
		name: 'Phones can join',
		state: 'not-ready',
		line: '',
		details: p.join.ask,
		fix: { label: p.ask(admin), action: 'admin.ask' }
	};
	const tv: CheckView = {
		id: 'tv',
		name: 'The TV is connected',
		state: 'not-ready',
		line: '',
		details: p.tv.not('192.168.1.20:3000'),
		fix: { label: 'Pair the TV', action: 'tv.pair' }
	};

	const rows: { name: string; check: CheckView; canHideForRoom?: boolean; offline?: boolean }[] = [
		{ name: 'ready', check: { id: 'tv', name: 'The TV is connected', state: 'ready', line: '' } },
		{ name: 'not-ready', check: test, canHideForRoom: true },
		{ name: 'details', check: tv },
		{ name: 'needs-you', check: sound },
		{ name: 'checking', check: { ...test, state: 'checking' } },
		{ name: 'box-guest', check: make },
		{ name: 'box-host', check: make, canHideForRoom: true },
		{ name: 'hard', check: join },
		{
			name: 'asked',
			check: { ...make, line: `${make.line} · ${p.asked(admin, '21:40')}`, askedAdmin: { by: admin, at: '21:40' } }
		},
		{ name: 'hidden-mine', check: { ...make, line: `${p.hiddenMine} · ${make.line}`, hiddenFor: 'me' } },
		{ name: 'skipped', check: { ...make, line: '', hiddenFor: 'room' }, canHideForRoom: true },
		{ name: 'offline', check: { ...test, lastChecked: '21:40' }, canHideForRoom: true, offline: true },
		{
			name: 'tv-dropped',
			check: {
				...tv,
				line: p.tv.down,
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
