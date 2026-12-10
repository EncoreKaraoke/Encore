<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'C13', title: 'Settings row', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import type { LockView, PersonView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import Clock from '../icons/Clock.svelte';
	import Close from '../icons/Close.svelte';
	import Host from '../icons/Host.svelte';
	import Info from '../icons/Info.svelte';
	import Moon from '../icons/Moon.svelte';
	import Qr from '../icons/Qr.svelte';
	import Queue from '../icons/Queue.svelte';
	import Search from '../icons/Search.svelte';
	import Skip from '../icons/Skip.svelte';
	import User from '../icons/User.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';

	// Gallery fixtures: sample settings from the style guide's #c-set; real pages pass their own catalogue copy.
	const s = {
		party: 'The party',
		saves: 'Changes save by themselves.',
		setup: 'Setup checklist',
		setupHint: 'Phones, sound and songs',
		quiet: 'Skip a quiet phone',
		quietHint: 'If nobody answers, they sing after the next person',
		songs: 'Songs each in the line',
		songsHint: 'How many one person can queue',
		whoSkips: 'Who can skip',
		singerHost: 'The singer and host',
		motion: 'Reduce motion',
		motionHint: 'Signs stay lit; nothing flickers or slides',
		lines: 'Lines before and after',
		linesHint: 'Most it can show is 3',
		size: 'Lyric size on the TV',
		code: 'Room code',
		version: 'Version',
		online: 'Search online for songs',
		offline: "Needs a connection. You're offline",
		sound: 'Where sound plays'
	};
	const alex: PersonView = {
		id: 'p-alex',
		name: 'Alex',
		firstName: 'Alex',
		slot: 3,
		here: true,
		away: false,
		isHost: true,
		joinedAt: '2026-12-04T20:00:00Z',
		sungTonight: 2
	};
	const lock: LockView = { by: alex };
	const away: LockView = { by: { ...alex, away: true }, away: { opensInMin: 2 } };
	const ok = () => Promise.resolve();
	const never = () => new Promise<void>(() => {});
	const fail = () => Promise.reject(new Error('gallery'));
	// A slow save that writes the value back only when it lands, as a real store would.
	let rapid = $state(false);
	const slow = (v: boolean) =>
		new Promise<void>((done) =>
			setTimeout(() => {
				rapid = v;
				done();
			}, 300)
		);
	const at = '#settings';

	let quiet = $state(true);
	let motion = $state(false);
	let songs = $state(3);
	let lines = $state(3);
	let size = $state('bigger');
	let sound = $state('tv');
	const sizes = [
		{ value: 'big', label: 'Big' },
		{ value: 'bigger', label: 'Bigger' },
		{ value: 'huge', label: 'Huge' }
	];
	const outputs = [
		{ value: 'tv', label: 'TV speakers' },
		{ value: 'laptop', label: 'This laptop' },
		{ value: 'bt', label: 'Bluetooth speaker', helper: 'Not connected' }
	];

	// Saving and Couldn't save are what a tap leads to, so the gallery taps those rows once.
	let root: HTMLElement;
	onMount(() => {
		for (const el of root.querySelectorAll<HTMLElement>(
			':is([data-state-name="saving"], [data-state-name="error"]) :is([role="switch"], [role="group"] button:last-child)'
		))
			el.click();
	});
</script>

<div class="states" bind:this={root}>
	<div data-state-name="group">
		<SettingsGroup title={s.party} footnote={s.saves}>
			<SettingsRow
				label={s.setup}
				helper={s.setupHint}
				icon={Host}
				control={{ kind: 'navigate', href: at, tag: { variant: 'warn', label: t.you.home.toFix(2) } }}
			/>
			<SettingsRow
				label={s.quiet}
				helper={s.quietHint}
				icon={Clock}
				control={{
					kind: 'toggle',
					checked: quiet,
					onchange: async (v) => {
						quiet = v;
					}
				}}
			/>
			<SettingsRow
				label={s.songs}
				helper={s.songsHint}
				icon={Queue}
				control={{
					kind: 'stepper',
					value: songs,
					min: 1,
					max: 5,
					onchange: async (v) => {
						songs = v;
					}
				}}
			/>
			<SettingsRow label={s.whoSkips} icon={Skip} control={{ kind: 'navigate', href: at, value: s.singerHost }} />
		</SettingsGroup>
	</div>

	<div data-state-name="variants">
		<SettingsGroup>
			<SettingsRow label={t.you.home.name} icon={User} control={{ kind: 'navigate', href: at, value: 'Sam' }} />
			<SettingsRow
				label={s.motion}
				helper={s.motionHint}
				icon={Moon}
				control={{
					kind: 'toggle',
					checked: motion,
					onchange: async (v) => {
						motion = v;
					}
				}}
			/>
			<SettingsRow
				label={s.lines}
				helper={s.linesHint}
				control={{
					kind: 'stepper',
					value: lines,
					min: 0,
					max: 3,
					onchange: async (v) => {
						lines = v;
					}
				}}
			/>
			<SettingsRow
				label={s.size}
				control={{
					kind: 'segmented',
					value: size,
					options: sizes,
					onchange: async (v) => {
						size = v;
					}
				}}
			/>
			<SettingsRow label={s.code} icon={Qr} control={{ kind: 'info', value: 'PINE 42' }} />
			<SettingsRow label={s.version} icon={Info} control={{ kind: 'info', value: '2.4.1' }} />
		</SettingsGroup>
	</div>

	<div data-state-name="radio">
		<SettingsGroup radiogroup={s.sound}>
			{#each outputs as o (o.value)}
				<SettingsRow
					label={o.label}
					helper={o.helper}
					control={{
						kind: 'radio',
						checked: sound === o.value,
						group: 'sound',
						onchange: async () => {
							sound = o.value;
						}
					}}
				/>
			{/each}
		</SettingsGroup>
	</div>

	<div data-state-name="select">
		<SettingsGroup>
			<SettingsRow
				label={s.sound}
				control={{
					kind: 'select',
					value: sound,
					title: s.sound,
					options: outputs.map((o) => ({ value: o.value, label: o.label, hint: o.helper })),
					onchange: async (v) => {
						sound = v;
					}
				}}
			/>
		</SettingsGroup>
	</div>

	<!-- Each row opens its own screen's confirm (#5111): G-29's Delete your history and Log out, G-31's Sign out. -->
	<div data-state-name="destructive">
		<SettingsGroup>
			<SettingsRow
				label={t.you.home.delhist}
				icon={Close}
				control={{
					kind: 'destructive',
					confirm: {
						title: t.confirm.delhist.title,
						body: t.confirm.delhist.body,
						confirmLabel: t.confirm.delhist.yes,
						danger: true,
						onconfirm: ok
					}
				}}
			/>
			<SettingsRow
				label={t.you.account.signOut}
				icon={User}
				control={{
					kind: 'destructive',
					confirm: {
						title: t.you.account.signOutConfirm.title,
						body: t.you.account.signOutConfirm.body,
						confirmLabel: t.you.account.signOutConfirm.yes,
						onconfirm: ok
					}
				}}
			/>
			<SettingsRow
				label={t.you.home.logout}
				icon={User}
				control={{
					kind: 'destructive',
					confirm: {
						title: t.confirm.logout.title,
						body: t.confirm.logout.body,
						confirmLabel: t.confirm.logout.yes,
						onconfirm: fail
					}
				}}
			/>
		</SettingsGroup>
	</div>

	<!-- G-31's Keep: turning it off asks first, and the switch stays on until yes. -->
	<div data-state-name="toggle-confirm">
		<SettingsGroup title={t.you.account.groupKeep}>
			<SettingsRow
				label={t.you.account.keep}
				control={{
					kind: 'toggle',
					checked: true,
					onchange: ok,
					confirmOff: {
						title: t.you.account.keepOffConfirm.title,
						body: t.you.account.keepOffConfirm.body,
						confirmLabel: t.you.account.keepOffConfirm.yes,
						icon: Close,
						danger: true
					}
				}}
			/>
		</SettingsGroup>
	</div>

	<div data-state-name="disabled">
		<SettingsGroup>
			<SettingsRow
				label={s.online}
				icon={Search}
				disabledReason={s.offline}
				control={{ kind: 'toggle', checked: false, onchange: ok }}
			/>
		</SettingsGroup>
	</div>

	<div data-state-name="rapid">
		<SettingsGroup>
			<SettingsRow label={s.motion} icon={Moon} control={{ kind: 'toggle', checked: rapid, onchange: slow }} />
		</SettingsGroup>
	</div>

	<div data-state-name="saving">
		<SettingsGroup>
			<SettingsRow label={s.quiet} icon={Clock} control={{ kind: 'toggle', checked: false, onchange: never }} />
		</SettingsGroup>
	</div>

	<div data-state-name="error">
		<SettingsGroup>
			<SettingsRow label={s.quiet} icon={Clock} control={{ kind: 'toggle', checked: false, onchange: fail }} />
			<SettingsRow
				label={s.songs}
				icon={Queue}
				control={{ kind: 'stepper', value: 3, min: 1, max: 5, onchange: fail }}
			/>
		</SettingsGroup>
	</div>

	<div data-state-name="locked">
		<SettingsGroup>
			<SettingsRow
				label={t.host.control.settings.label}
				lock={lock}
				onlocked={() => {}}
				control={{ kind: 'toggle', checked: true, onchange: ok }}
			/>
			<SettingsRow
				label={t.host.control.skip.label}
				lock={away}
				control={{ kind: 'navigate', href: at, value: s.singerHost }}
			/>
		</SettingsGroup>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-xl);
	}
</style>
