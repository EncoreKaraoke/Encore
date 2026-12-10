<!-- A status region in the page from boot whose text alone changes (#5253): a region mounted with its words isn't
  reliably read (FRONTEND.md), so a plate that comes and goes says its sentence here instead. Emptied first and filled
  a beat later, as EncToaster's regions are, so the same sentence again is read again. Visually hidden: the plate
  shows the words. -->
<script lang="ts">
	let { text, region }: { text: string; region: string } = $props();

	let said = $state('');
	$effect(() => {
		const next = text;
		said = '';
		if (!next) return;
		const fill = setTimeout(() => void (said = next), 50);
		return () => clearTimeout(fill);
	});
</script>

<p class="vh" role="status" data-region={region}>{said}</p>
