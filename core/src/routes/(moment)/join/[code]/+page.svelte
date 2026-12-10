<!-- G-01 §5: `/join/[code]` while its preview is on the way. Nothing for the first 300 ms (the S-04 rule), then
  "Finding the party…" with a spinner and no form, then from 5 s (or once the fetch fails) "Still looking…", with
  Type the room code as the main way on. A fetch that fails keeps looking: it is read again every few seconds.
  Once the preview is in, the join itself (`JoinView`); a refetch (every 15 s, or a retry) keeps it on screen. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import MomentShell from '$lib/client/moment/MomentShell.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import JoinView from '$lib/client/join/JoinView.svelte';
	import { withJoinNext } from '$lib/join-next';
	import { noteEntry } from '$lib/client/shell/back';
	import { FINDING_MS, SLOW_MS, retryDelay, type JoinLookup } from '$lib/client/join/name';

	let { data } = $props();

	// D-32 `?state=join-finding` / `join-slow` (01 §7.1): a fixture build holds the page in that view.
	const held =
		typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__
			? (page.url.searchParams
					.get('state')
					?.split(',')
					.find((s) => s === 'join-finding' || s === 'join-slow') ?? null)
			: null;

	let found = $state<JoinLookup | null>(null);
	/** Failed reads in a row; each one schedules the next try. */
	let fails = $state(0);
	const lost = $derived(fails > 0);
	$effect(() => {
		const p = data.lookup;
		let live = true;
		p.then(
			(v) => {
				if (!live) return;
				found = v;
				fails = 0;
			},
			() => {
				if (live) fails += 1;
			}
		);
		return () => {
			live = false;
		};
	});
	// Keeps looking: a failed read is tried again, backing off, while nothing has been found.
	$effect(() => {
		if (!fails || found) return;
		const id = setTimeout(() => void invalidateAll(), retryDelay(fails));
		return () => clearTimeout(id);
	});
	// The connection back (the S-01 banner's Try again, or by itself) reads the preview now rather than waiting out its
	// backoff (#4990). Only on the change: a read that fails while online keeps backing off.
	let wasConn = untrack(() => party.connection);
	$effect(() => {
		const now = party.connection;
		const was = wasConn;
		wasConn = now;
		if (now === 'online' && was !== 'online' && untrack(() => fails > 0 && !found)) void invalidateAll();
	});

	// The two clocks from arrival: Finding after 300 ms, Still looking after 5 s.
	let waited = $state(0);
	$effect(() => {
		const a = setTimeout(() => (waited = 1), FINDING_MS);
		const b = setTimeout(() => (waited = 2), SLOW_MS);
		return () => {
			clearTimeout(a);
			clearTimeout(b);
		};
	});
	const view = $derived(
		held === 'join-slow' || (!found && (lost || waited >= 2))
			? 'slow'
			: held === 'join-finding' || (!found && waited >= 1)
				? 'finding'
				: null
	);

	let routed = $state(false);
	let cold = $state(false);
	afterNavigate((n) => {
		noteEntry(n);
		if (routed) return;
		cold = n.type === 'enter';
		routed = true;
	});
	const code = untrack(() => data.code);
	// A push (§6, #4918 ruling): Back from G-02 returns here.
	const toCode = () =>
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()'s path plus a checked `?next=`
		void goto(withJoinNext(resolve('/join'), page.url.searchParams.get('next')));
</script>

{#if view}
	<MomentShell
		screen="G-01"
		icon={Wifi}
		spinner
		busyLabel={t.join.finding.sr}
		title={view === 'slow' ? t.join.finding.slowTitle : t.join.finding.title}
		text={view === 'slow' ? undefined : t.join.finding.body(code)}
	>
		{#snippet actions()}
			<Button variant={view === 'slow' ? 'primary' : 'quiet'} size="action" block onclick={toCode}
				>{t.join.finding.typeCode}</Button
			>
		{/snippet}
	</MomentShell>
{:else if found}
	<JoinView data={{ code: data.code, ...found }} flicker={cold} routed={routed} />
{/if}
