<!-- The new screens' Toaster (02 C9, C-TST-01): one at a time, 5 s, bottom-centre above the dock. It loads its own
  toaster chunk (./toaster.ts, not the old sonner wrapper) only when $lib/ui/toast says a toast is wanted, by URL as
  the phone layout does, so no first load ships svelte-sonner (toast-lazy.test.ts). Never on /tv (AR-06). -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { Toaster as ToasterComponent } from './toaster';
	import { durations } from '$lib/design/tokens';
	import { whenToastNeeded } from '$lib/ui/toast';
	import toasterUrl from 'virtual:enc-toaster-url';

	let Toaster = $state<typeof ToasterComponent>();
	onMount(() => {
		let attempt = 0;
		let loading = false;
		// A failed import() stays failed for its URL, so the next toast asks for a new one.
		const load = () => {
			if (Toaster || loading) return;
			loading = true;
			const url = attempt++ ? `${toasterUrl}?retry=${attempt}` : toasterUrl;
			import(/* @vite-ignore */ url).then(
				(m: { Toaster: typeof ToasterComponent }) => void (Toaster = m.Toaster),
				() => void (loading = false)
			);
		};
		return whenToastNeeded(load);
	});
</script>

{#if Toaster}
	<Toaster
		theme="dark"
		visibleToasts={1}
		duration={durations.toast}
		position="bottom-center"
		offset="calc(var(--dock-h, 0px) + var(--enc-space-xs))"
		toastOptions={{ unstyled: true }}
	/>
{/if}
