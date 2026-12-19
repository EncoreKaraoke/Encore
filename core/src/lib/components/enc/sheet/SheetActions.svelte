<script lang="ts">
	import { Button, type EncButtonVariant } from '$lib/components/ui/button';
	import type { SheetAction } from './sheet-action';

	// #5852 PR 3: a sheet footer's buttons, block wide in the sheet's `.foot` grid: the main action, then the second choice.
	let { primary, secondary }: { primary?: SheetAction; secondary?: SheetAction } = $props();
</script>

{#snippet action({ label, icon: Icon, variant, size = 'action', ...rest }: SheetAction, fallback: EncButtonVariant)}
	<Button variant={variant ?? fallback} size={size} block {...rest}
		>{#if Icon}<Icon aria-hidden="true" />{/if}{label}</Button
	>
{/snippet}

{#if primary}{@render action(primary, 'primary')}{/if}
{#if secondary}{@render action(secondary, 'quiet')}{/if}
