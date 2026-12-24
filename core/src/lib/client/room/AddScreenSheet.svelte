<!-- C-09 Add a screen's sheet (C9 ResponsiveSheet) around its body (AddScreenBody), with Done. People opens it
  (shallow, AR-32); every close is `onclose`, which goes back. See docs/FRONTEND.md#c-09-add-a-screen. -->
<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { t } from '$lib/copy';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import AddScreenBody from './AddScreenBody.svelte';

	type Props = ComponentProps<typeof AddScreenBody> & { open: boolean; onclose: () => void };
	let { open, onclose, ...body }: Props = $props();
</script>

<ResponsiveSheet open={open} title={t.room.addScreen.title} size="auto" onclose={onclose} data-screen="C-09">
	<AddScreenBody {...body} />
	{#snippet footer()}
		<div data-region="sheet-foot">
			<SheetActions primary={{ label: t.room.addScreen.done, icon: Check, onclick: onclose, 'data-done': '' }} />
		</div>
	{/snippet}
</ResponsiveSheet>
