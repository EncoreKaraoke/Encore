<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'SettingsSplit', title: 'List and detail (wide)', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSplit from './SettingsSplit.svelte';

	// ENC-NGSET-013: Room settings' list beside its open page, as the wide mock draws it (settings-crate-1180x820).
	// Each row opens on the right; Crates goes one deeper, to a crate with its small back row.
	type Row = 'screens' | 'crates' | 'people' | 'turns';
	const r = t.room;
	const names: Record<Row, string> = {
		screens: t.host.control.screens.label,
		crates: t.host.control.crates.label,
		people: t.line.everyone,
		turns: r.turns.title
	};
	const crate = 'Duets';

	let open = $state<Row | null>(null);
	let deep = $state(false);
	let lastCall = $state(false);
	let songs = $state(10);

	const go = (row: Row) => (e: MouseEvent) => {
		e.preventDefault();
		open = row;
		deep = false;
	};
	const nav = (row: Row) =>
		({ kind: 'navigate', href: `#${row}`, current: open === row, onnavigate: go(row) }) as const;
</script>

<div class="frame">
	<SettingsSplit
		label={r.hub.title}
		open={open && names[open]}
		deeper={deep ? { name: crate, onback: () => (deep = false) } : null}
		onback={() => {
			open = null;
			deep = false;
		}}
	>
		{#snippet list()}
			<SettingsRow
				label={r.phases.lastCall}
				control={{
					kind: 'toggle',
					checked: lastCall,
					onchange: async (v) => {
						lastCall = v;
					}
				}}
			/>
			<SettingsRow
				label={r.turns.limit.label}
				control={{
					kind: 'stepper',
					value: songs,
					min: 1,
					max: 20,
					onchange: async (v) => {
						songs = v;
					}
				}}
			/>
			{#each Object.keys(names) as Row[] as row (row)}
				<SettingsRow label={names[row]} control={nav(row)} />
			{/each}
		{/snippet}
		{#snippet detail()}
			{#if open === 'crates' && !deep}
				<SettingsRow
					label={crate}
					control={{
						kind: 'navigate',
						href: '#duets',
						value: r.crates.caption(6),
						onnavigate: (e) => {
							e.preventDefault();
							deep = true;
						}
					}}
				/>
			{:else if open === 'crates'}
				<SettingsRow
					label={r.crates.featured}
					control={{ kind: 'toggle', checked: true, onchange: () => Promise.resolve() }}
				/>
			{:else}
				<!-- The other pages are 004-009's; one row stands in for each here. -->
				<SettingsRow
					label={r.turns.grace.label}
					control={{ kind: 'toggle', checked: false, onchange: () => Promise.resolve() }}
				/>
			{/if}
		{/snippet}
	</SettingsSplit>
</div>

<style>
	.frame {
		min-height: 30rem;
	}
</style>
