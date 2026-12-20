<!-- A-08 §4 ModelPicker: under 60em C13's select row, opening a sheet of choices with "Reset to the default" when the
  worker overrides it; from 60em a native select in the row. Options a worker doesn't have are listed but disabled with
  their reason. Each width's control is hidden from the other (display: none), so only one is in the page's a11y tree.
  A change saves through `onchange`; a refusal rolls the native select back to the value it was given. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Tag, { type TagVariant } from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { NativeSelect, NativeSelectOption } from '$lib/components/ui/native-select';

	interface Option {
		value: string;
		label: string;
		hint?: string;
		disabled?: boolean;
	}
	interface Props {
		label: string;
		helper?: string;
		badge?: string;
		badgeVariant?: TagVariant;
		/** The worker lacks the picked model (00-shell's `problem`): the row is on the warn plate (admin.css `.setr.missing`). */
		missing?: boolean;
		value: string;
		options: Option[];
		disabledReason?: string;
		/** Shown in the sheet when the worker overrides this field. */
		reset?: { label: string; onreset: () => void };
		onchange: (v: string) => Promise<void>;
		/** The row's last line (A-09's "N of M workers use this"): under the helper on a laptop (`inRow`), under the row on
		 *  a phone. */
		children?: Snippet<[inRow: boolean]>;
	}
	let {
		label,
		helper,
		badge,
		badgeVariant,
		missing = false,
		value,
		options,
		disabledReason,
		reset,
		onchange,
		children
	}: Props = $props();

	const id = $props.id();
	let picked = $state<string | undefined>(undefined);
	const shown = $derived(picked ?? value);

	async function pickNative(v: string) {
		picked = v;
		await onchange(v).catch(() => {});
		picked = undefined;
	}
</script>

<div class="phone" class:missing={missing}>
	<SettingsRow
		label={label}
		helper={helper}
		badge={badge}
		badgeVariant={badgeVariant}
		disabledReason={disabledReason}
		control={{ kind: 'select', title: label, value, options, onchange, reset }}
	/>
	{@render children?.(false)}
</div>
<div class="laptop">
	<label class="row" class:missing={missing} for="{id}-s">
		<span class="tx">
			<!-- The badge follows the name on its line, as the prototype's `<b>` holds its tag. -->
			<b
				>{label}{#if badge}<Tag label={badge} variant={badgeVariant} />{/if}</b
			>
			<!-- A missing model's helper leads with the warn icon, as the prototype's `.setr.missing` line. -->
			{#if disabledReason ?? helper}<small
					>{#if missing && !disabledReason}<Alert aria-hidden="true" />{/if}{disabledReason ?? helper}</small
				>{/if}
			{@render children?.(true)}
		</span>
		<NativeSelect
			id="{id}-s"
			value={shown}
			disabled={Boolean(disabledReason)}
			onchange={(e: Event) => void pickNative((e.currentTarget as HTMLSelectElement).value)}
		>
			{#each options as o (o.value)}
				<NativeSelectOption value={o.value} disabled={o.disabled}
					>{o.hint ? `${o.label} · ${o.hint}` : o.label}</NativeSelectOption
				>
			{/each}
		</NativeSelect>
	</label>
</div>

<style>
	/* admin.css `.setr{border:0}` beats `.setcard>*+*`: a row has no divider over it, so neither does this one. */
	:global(.setcard) > .phone,
	:global(.setcard) > .laptop {
		border-top: 0;
	}
	.laptop {
		display: none;
	}
	@media (width >= 60em) {
		.phone {
			display: none;
		}
		.laptop {
			display: block;
		}
	}
	/* admin.css `.setr.stack`: the name and help, the select under them. */
	.row {
		display: grid;
		gap: var(--enc-space-2xs);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.tx {
		display: grid;
		gap: var(--enc-space-3xs);
	}
	/* admin.css `.setr .tx > b`: the name and its badge on one line. Its colour names the token, so a dimmed card's
	   step-down reaches it (#5174 review); inherited, it kept the page's rice. */
	.tx > b {
		color: var(--enc-color-text-primary);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-weight: var(--enc-font-weight-semibold);
	}
	small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		/* admin.css `.setr .tx > small`. */
		line-height: var(--enc-font-line-height-hint);
	}
	/* admin.css `.setr.missing`: the warn plate, ringed inside, its helper in the warn colour. */
	.row.missing,
	.phone.missing > :global(.setr) {
		background: var(--enc-color-status-warn-plate);
		box-shadow: inset 0 0 0 var(--enc-border-line) var(--enc-color-status-warn-fg);
	}
	/* admin.css `svg.i`, inline in the line. */
	small :global(svg) {
		display: inline-block;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		vertical-align: text-bottom;
		margin-inline-end: var(--enc-space-3xs);
	}
	.row.missing small,
	.phone.missing > :global(.setr .tx > small) {
		color: var(--enc-color-status-warn-fg);
	}
</style>
