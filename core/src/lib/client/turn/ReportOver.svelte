<!-- G-24's Report lyrics (G-10's sheet) on its shallow `report` entry, over Singing and then over the after-song: it
  reports the song, not the turn, so a half-typed note outlives the song (DL-BLD-194). Send or close takes its entry
  back, so the first Back on the after-song leaves it. Mounted by `/turn` and the Singing overlay, beside their hosts. -->
<script module lang="ts">
	// The lyric line on the card when Report was tapped (#3632), kept here as Singing goes; cleared once the sheet
	// closes, so a Forward reopen doesn't send a stale line.
	const held = $state<{ line: string | null }>({ line: null });
	export const holdReportLine = (line: string | null): void => void (held.line = line);
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { closeOverlay } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';

	const sheet = lazySheet('report', () => import('$lib/client/song/ReportSheet.svelte'));
	const id = $derived(page.state.sheet === 'report' ? page.state.song : undefined);
	$effect(() => {
		if (id) void sheet.load();
		else held.line = null;
	});
</script>

{#if sheet.component && id}
	{#key id}<sheet.component id={id} line={held.line} onclose={closeOverlay} />{/key}
{/if}
