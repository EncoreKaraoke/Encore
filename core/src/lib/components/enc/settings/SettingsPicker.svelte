<!-- C-SET-02: a select row's picker, a sheet of tick rows with an optional footer reset (A-08's "Reset to the default"). -->
<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '../sheet/ResponsiveSheet.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import type { SettingsControl } from './settings-row';

	interface Props {
		control: Extract<SettingsControl, { kind: 'select' }>;
		/** The value shown, which may be a save's ahead of the room's. */
		value: string;
		open: boolean;
		onclose: () => void;
		/** A pick; the sheet has already asked to close. */
		onpick: (value: string) => void;
	}
	let { control: c, value: v, open, onclose, onpick }: Props = $props();

	const radio = (value: string): SettingsControl => ({
		kind: 'radio',
		checked: value === v,
		group: c.title,
		onchange: async () => {
			onclose();
			onpick(value);
		}
	});
</script>

<ResponsiveSheet open={open} title={c.title} onclose={onclose}>
	<SettingsGroup radiogroup={c.title}>
		{#each c.options as o (o.value)}
			<SettingsRow
				label={o.label}
				helper={o.disabled ? undefined : o.hint}
				disabledReason={o.disabled ? o.hint : undefined}
				control={radio(o.value)}
			/>
		{/each}
	</SettingsGroup>
	{#snippet footer()}
		{#if c.reset}
			{@const r = c.reset}
			<Button
				variant="quiet"
				block
				onclick={() => {
					onclose();
					r.onreset();
				}}>{r.label}</Button
			>
		{/if}
	{/snippet}
</ResponsiveSheet>
