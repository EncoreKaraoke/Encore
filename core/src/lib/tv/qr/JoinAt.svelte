<!-- "Join at {address}" on the TV (DL-BLD-87, #3860): the address is never broken inside, so the line wraps before
  it ("127.0.0.1: / 3419" on T-16 was typed as two). The address comes without its scheme (`joinAddressLabel`). -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';

	let { address }: { address: string | null } = $props();

	const text = $derived(address ? t.tv.t02.joinAt(address) : '');
	const at = $derived(address ? text.lastIndexOf(address) : 0);
</script>

<!-- #5273: no address phones can open (null, TVS-52) says nothing here; the QR's place says it. -->
{#if address}{text.slice(0, at)}<span class="addr" data-join-address>{address}</span>{text.slice(
		at + address.length
	)}{/if}

<style>
	.addr {
		white-space: nowrap;
	}
</style>
