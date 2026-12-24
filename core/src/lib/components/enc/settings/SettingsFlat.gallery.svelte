<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'NGSET-002', title: 'Settings rows, flat', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGSET-002's row kinds on flat groups: a value row with the fix dot, the stepper with its hint and No limit past
	// 20, an in-row edit and an add row, two waits (a count and an Undo), and two in-row confirms, of which one opens at
	// a time. Names and values are sample data.
	import { t } from '$lib/copy';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsConfirmRow from './SettingsConfirmRow.svelte';
	import SettingsFieldRow from './SettingsFieldRow.svelte';
	import SettingsPendingRow from './SettingsPendingRow.svelte';

	const w = t.confirm.inRow;
	const end = {
		row: t.host.control.night.label,
		ask: t.confirm.endNight.title,
		keep: t.turn.singing.keepGoing,
		act: w.endAct
	};
	const leave = w.leave("Maya's room");
	let songs = $state(19);
	let name = $state("Maya's room");
	let done = $state<string | null>(null);
	let asked = $state(true);
	let askedSam = $state(true);
	const until = Date.now() + 120_000;
</script>

<div data-state="rows">
	<SettingsGroup flat>
		<SettingsRow
			label={t.host.control.crates.label}
			control={{ kind: 'navigate', href: '#settings', value: w.noneYet, fix: true }}
		/>
		<SettingsRow
			label={t.room.turns.limit.label}
			helper={t.room.turns.limit.hint}
			control={{
				kind: 'stepper',
				value: songs,
				min: 1,
				max: 20,
				unlimited: { value: 0, label: t.room.turns.limit.none },
				onchange: async (n) => void (songs = n)
			}}
		/>
		<SettingsFieldRow
			label={t.playlist.name.label}
			value={name}
			button={t.you.name.save}
			onsave={async (v) => void (name = v)}
		/>
		<SettingsFieldRow label={w.code} create={t.room.addScreen.title} button={t.song.addLabel} onsave={async () => {}} />
	</SettingsGroup>
</div>
<div data-state="pending">
	<SettingsGroup flat>
		{#if asked}
			<SettingsPendingRow
				label={w.asked('Maya')}
				sub={w.takeIn}
				until={until}
				action={t.state.cancel}
				onaction={() => (asked = false)}
			/>
		{/if}
		{#if askedSam}
			<SettingsPendingRow label={w.askedHost('Sam')} action={t.toast.undo} onaction={() => (askedSam = false)} />
		{/if}
	</SettingsGroup>
</div>
<div data-state="confirm" data-done={done ?? undefined}>
	<SettingsGroup flat>
		<SettingsConfirmRow
			label={end.row}
			question={end.ask}
			keep={end.keep}
			act={end.act}
			onconfirm={async () => void (done = 'end')}
		/>
	</SettingsGroup>
	<SettingsGroup flat>
		<SettingsConfirmRow
			label={leave.row}
			question={leave.ask}
			keep={leave.keep}
			act={leave.act}
			onconfirm={async () => void (done = 'leave')}
		/>
	</SettingsGroup>
</div>
