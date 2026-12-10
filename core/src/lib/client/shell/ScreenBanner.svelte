<!-- S-01 §3: the shell's connection banner, drawn where a screen puts it in its own column (OWN_BANNER), as the
  prototype's screens call `connBanner()` inside their `.bd`. Nothing on a route the shell draws it for. -->
<script lang="ts">
	import { screenBanner } from './screen-banner';

	/** A full page over any route (S-10): it draws the banner whoever owns it. */
	let { over = false }: { over?: boolean } = $props();
	const own = screenBanner(over);
	const banner = $derived(own());
</script>

{@render banner?.()}
