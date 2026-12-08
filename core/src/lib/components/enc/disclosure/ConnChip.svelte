<!-- Lean R5-90: a sheet or drawer header's "Reconnecting…" chip while the phone is offline, as the banner under the
  sheet can't be seen. Not a live region: role=status stays on the banner alone, so the state is announced once. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';

	let { offline }: { offline: boolean } = $props();
</script>

{#if offline}<Tag variant="warn" icon={Wifi} label={t.state.conn.chip} />{/if}
