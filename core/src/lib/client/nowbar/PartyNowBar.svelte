<!-- G-18 (02 C1, C-NOW-01 to C-NOW-05, C-DRW-01): the Now bar wired to the party store. The bar reads no store field
  itself: this derives its props (myStatusOf, nowViewOf, the S-01 banner state, the handle's dot) and its actions
  (open the drawer, Clap, Get ready). It renders the tab bar alone until `party.me` arrives.
  shortcut: no first-time hint yet (G-18 §5's device.seenHints, AT-17); the beat ring keeps its default tempo until
  beat data reaches phones (#1940). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { myStatusOf } from '$lib/party/derive';
	import { connectionBanner, pillConnection } from '$lib/client/state/useConnectionBanner.svelte';
	import { openDrawer } from '$lib/client/shell/history.svelte';
	import { ops } from '$lib/client/shell/session';
	import type { TabBarProps } from '$lib/client/nav/TabBar.svelte';
	import NowBar from './NowBar.svelte';
	import type { NowPillProps } from './NowPill.svelte';
	import { dotOf, elapsedOf, nowViewOf, opensAt, toFixOf } from './from-party';

	let { tab }: { tab: TabBarProps['current'] } = $props();

	// The clock behind time left and the progress line: once a second while the page is visible (G-18 §7).
	let nowMs = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => {
			if (document.visibilityState === 'visible') nowMs = Date.now();
		}, 1000);
		return () => clearInterval(id);
	});

	const me = $derived(myStatusOf(party, nowMs));
	const now = $derived(
		nowViewOf(party.now, { person: (id) => party.personView(id), song: (id) => party.songView(id) })
	);
	const toFix = $derived(toFixOf(party.room));
	const host = $derived(party.room?.host ?? null);
	const dot = $derived(
		dotOf({
			meId: party.me?.singerId ?? null,
			host,
			hostName: (host && party.people.get(host.by.singerId)?.firstName) || t.singer.host,
			toFix,
			started: party.room?.started ?? true,
			singing: me.kind === 'singing',
			nowMs
		})
	);

	// 01 §4.5: a reason is new once per party, so the seen list lives for the session.
	const SEEN_KEY = 'enc-dot-seen';
	const seen = new SvelteSet<string>(readSeen());
	function readSeen(): string[] {
		try {
			const v: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]');
			return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
		} catch {
			return [];
		}
	}
	// Opening the drawer clears the dot.
	$effect(() => {
		if (!page.state.drawer || !dot || seen.has(dot.key)) return;
		seen.add(dot.key);
		try {
			sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
		} catch {
			// private mode: the dot just comes back on reload
		}
	});

	const pill = $derived<NowPillProps | undefined>(
		party.me
			? {
					now,
					me,
					room: { started: party.room?.started ?? true, toFix },
					paused: party.now?.state === 'paused',
					connection: pillConnection(connectionBanner.showFor),
					tv: party.tv === 'reconnecting' ? 'reconnecting' : 'ok',
					newDot: !!dot && !seen.has(dot.key),
					...(dot ? { newReason: dot.reason } : {}),
					hint: 'none',
					// G-27 §11: the room turned reactions off, so there's no Clap to show.
					reactions: party.room?.settings.tvOnScreen.cheers !== false,
					elapsedSec: elapsedOf(party.now, nowMs),
					onopen: () => openDrawer(opensAt(me, !!party.me?.isHost)),
					// D-06: one Clap op; the cooldown and "Nice!" are the button's, the count the server's.
					oncheer: () => {
						if (party.now) ops()?.run({ op: 'react', turnId: party.now.turnId, kind: 'clap' });
					},
					onready: () => void goto(resolve('/turn'))
				}
			: undefined
	);
</script>

<NowBar tab={tab} pill={pill} />
