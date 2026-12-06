<script lang="ts">
	/* The old phone pages left until the admin switch: This machine (`/settings/server`) and `/host`. The dock, the
	   Queue sheet and `/queue` went with Room settings' follow-up; Now playing and the line are the drawer's (H-01). */
	import '../../phone.css';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { toast, whenToastNeeded } from '$lib/ui/toast';
	import { room } from '$lib/stores/room';
	import type { Toaster as ToasterComponent } from '$lib/components/ui/sonner';
	import toasterUrl from 'virtual:toaster-url';

	let { children } = $props();

	let lost = $state(false);
	onMount(() =>
		room.subscribe(() => {
			// Another tab joined as someone new: this phone is them now, so it starts over at `/` as them (proposal 20).
			if (room.replacedBy) return void location.assign(resolve('/'));
			lost = room.lostName !== null;
		})
	);

	/* Only phone routes mount this layout, so the TV never opens a `role=phone` socket. It mounts again on arrival
	   from /admin or /metrics, and `connect()` is idempotent. */
	onMount(() => void room.connect());
	/* The toaster loads when a toast is wanted, so no phone tab ships it before then (#1309); sonner holds every toast
	   pushed meanwhile and shows them on mount (below). The service worker precaches the chunk. A failed fetch is tried
	   again on the next toast or when the phone is back online, under a new URL: a browser keeps a failed import()
	   failed for the page's life. */
	let Toaster = $state<typeof ToasterComponent>();
	onMount(() => {
		let attempt = 0;
		let loading = false;
		const load = () => {
			if (Toaster || loading) return;
			loading = true;
			const url = attempt++ ? `${toasterUrl}?retry=${attempt}` : toasterUrl;
			import(/* @vite-ignore */ url).then(
				(m: { Toaster: typeof ToasterComponent }) => void (Toaster = m.Toaster),
				() => {
					loading = false;
					window.addEventListener('online', load, { once: true });
				}
			);
		};
		whenToastNeeded(load);
		// Fetched, not mounted, once the page settles, so a phone offline before its service worker still toasts (#1446).
		setTimeout(() => import(/* @vite-ignore */ toasterUrl).catch(() => {}), 1e3);
	});

	/* THE ONE SINK FOR THE LINK'S ERROR CHANNEL. The link drops a message nobody listens for, so a sink per route left
	   every route without one. The layout outlives every navigation between these pages. */
	onMount(() =>
		room.onError((message, kind, id) => {
			// `info` is a refusal that is nobody's mistake.
			if (kind === 'info') return void toast.info(message, { duration: 4000 });
			toast.error(message, { duration: 4000, id });
		})
	);

	/* A session lost: G-02's `/join`, in this entry's place (AR-30, AR-31). Left where it was, the page sat there with
	   nothing saying what had happened. */
	$effect(() => {
		if (lost) void goto(resolve('/join'), { replaceState: true });
	});
</script>

<!-- ONE TOASTER FOR EVERY OLD PHONE PAGE: `toast()` pushes into a module-level sonner store, and a toast pushed while
	no <Toaster> is mounted is held and replayed on the next mount, so a route-local mount showed a refusal late, on
	another page. With no dock, the offsets are sonner's own; the sides are the sheet gutter token. -->
{#if Toaster}
	<Toaster
		position="bottom-center"
		mobileOffset={{ left: 'var(--sheet-gutter)', right: 'var(--sheet-gutter)' }}
		style="--width: min(92vw, var(--sheet-max));"
	/>
{/if}

<div class="app-shell">
	{@render children()}
</div>

<style>
	/* THE CHIP (#1468): a secondary tap Button with `data-chip` is a pill that does one small thing, in place of a
	   sentence that said it; pressed, a toggle chip fills with the accent. Here, so it ships on the phone and not /tv. */
	:global([data-chip]) {
		border-radius: var(--radius-pill);
	}
	:global([data-chip][aria-pressed='true']) {
		background: var(--accent);
		color: var(--on-accent);
	}
	/* A Mac trackpad's rubber-band pulled the page below a band of canvas (#1607). The root is the page's own
	   colour, so a bounce that still happens shows no band; the glow stays on body. */
	:global(html) {
		background: var(--bg);
	}
	/* Fine pointers only, so a phone keeps pull-to-refresh and its own bounce. */
	@media (pointer: fine) {
		:global(html),
		:global(body) {
			overscroll-behavior-y: none;
		}
	}
</style>
