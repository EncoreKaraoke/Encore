<!-- C17 person pick (02 §7, C-23 §4): one person in the Hand over host sheet, their chip and "here", as one button. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';

	interface Props {
		person: PersonView;
		here: boolean;
		disabled?: boolean;
		onpick: (id: string) => void;
	}
	let { person, here, disabled = false, onpick }: Props = $props();
</script>

<button type="button" class="pick" disabled={disabled} onclick={() => onpick(person.id)} data-pick={person.id}>
	<SingerChip person={person} size="md" />
	{#if here}<span class="here">{t.host.hand.here}</span>{/if}
</button>

<style>
	.pick {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		/* The prototype's `.pick`: the chip close to the row's start, "here" right after it. */
		padding: var(--enc-space-2xs) var(--enc-space-md) var(--enc-space-2xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		color: var(--enc-color-text-primary);
		text-align: start;
	}
	.pick:disabled {
		opacity: var(--enc-opacity-disabled);
	}
	.here {
		flex: 1;
		min-width: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
