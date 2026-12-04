<!-- S-08 Removed from the room (D-24): who took you out, what happened to your songs, and the way back. Back to the
  start is the main way out, Join again the quiet one; both replace this entry (S-08 §6). -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { toast } from '$lib/ui/toast';
	import MomentShell from '$lib/client/moment/MomentShell.svelte';
	import { forgetRemoved, removedWaiting, restoreCheck } from '$lib/client/moment/restored';
	import { Button } from '$lib/components/ui/button';
	import People from '$lib/components/enc/icons/People.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';

	let { data } = $props();

	/** What the removal's navigation carried; a dev fixture's `?state=removed` stands in for it. A cold load has none. */
	const removed = $derived(page.state.removed ?? data.fixture);
	const title = $derived(t.state.removed.title(removed?.name || t.state.someone));
	// shortcut: `/join/{code}` is G-03's route; until it ships it is S-03's 404.
	const again = $derived(removed?.code ? `${resolve('/join')}/${encodeURIComponent(removed.code)}` : resolve('/join'));

	const ASK_EVERY_MS = 1_000;

	onMount(() => {
		document.querySelector<HTMLElement>('[data-screen="S-08"] h2')?.focus();
		// Only a removal that just happened can be undone. The removal keeps who and until when in `sessionStorage`, so a
		// reload inside the window still knows; a cold load later, or a fixture, has nothing to wait for.
		const waiting = removedWaiting(sessionStorage, Date.now());
		if (!waiting) return;
		// shortcut: the removal closed this phone's socket for good, so nothing pushes the restore; ask `/api/me` until the
		// window ends. Replace with a push once a removed phone keeps a socket (D-24 "me.patch").
		let stopped = false;
		const ask = async () => {
			if (stopped) return;
			const res = await fetch(resolve('/api/me')).catch(() => null);
			const body: unknown = res?.ok ? await res.json().catch(() => null) : null;
			if (stopped) return;
			const check = restoreCheck(res?.status ?? null, body, waiting.singerId);
			if (check !== 'not-yet') forgetRemoved(sessionStorage);
			if (check === 'restored') {
				// shortcut: `/` is the old home until switch group 1 (#2000), so its toaster says it.
				toast(t.toast.restored);
				return void goto(resolve('/'), { replaceState: true });
			}
			// Someone else joined on this phone: not the Undo, and nothing more to wait for.
			if (check === 'not-yet' && Date.now() < waiting.until) timer = setTimeout(ask, ASK_EVERY_MS);
		};
		let timer = setTimeout(ask, ASK_EVERY_MS);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});
</script>

<MomentShell screen="S-08" icon={People} title={title} text={t.state.removed.body}>
	{#snippet actions()}
		<Button variant="primary" size="action" block href={resolve('/join')} data-sveltekit-replacestate
			><Back />{t.state.removed.start}</Button
		>
		<Button variant="quiet" size="action" block href={again} data-sveltekit-replacestate
			>{t.state.removed.joinAgain}</Button
		>
	{/snippet}
</MomentShell>
