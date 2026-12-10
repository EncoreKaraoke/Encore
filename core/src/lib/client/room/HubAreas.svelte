<!-- C-01 §4 area list on the hub: The party, The TV, Tonight's moments and The box, as C13 settings rows with
  their helpers and values. A locked area shows "Locked" and still opens (its page shows the C-24 plate); Show the
  night plays T-11 on the TV between songs (D-17); End the night asks first (H-09); either says it's locked (C-24). Feature a crate opens H-10's sheet over /room (a shallow entry),
  or C-24 when crates are locked. The box's one row, The box's admin, opens G-36's admin door over /room. In the split
  view RoomAreas is the list, so only Tonight's moments show here. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { device } from '$lib/client/device.svelte';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import { page } from '$app/state';
	import { closeOverlay } from '$lib/client/shell/history.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import { ADMIN_DOOR } from '$lib/client/you/admin-door';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Screen from '$lib/components/enc/icons/Screen.svelte';
	import { areaGroups } from './areas';
	import { AREA_ICONS } from './area-icons';
	import { areaValues } from './hub';
	import { crateCount, crateName, loadCrateCount, revOf } from './crate-count';
	import { endNight, lastSong, showNight } from './end-night';

	const a = t.room.areas;
	const groups = areaGroups(false);

	const host = $derived(party.room?.host ?? null);
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	const values = $derived(
		party.room
			? areaValues(
					party.room,
					[...party.people.values()],
					toFixOf(party.room, device.hiddenOn(party.room.nightId)),
					$crateCount
				)
			: {}
	);
	// The featured crate's name (C-01 §4, #4935), from the same crates read as the count.
	const featuredName = $derived($crateName(party.room?.featuredCrateId));
	// Crates' count is the one value the room doesn't carry: read once per crate revision (#3528).
	$effect(() => {
		if (party.room) void loadCrateCount(revOf(party.room));
	});
	const locked = (control: string | null) =>
		control !== null && party.me?.capabilities[control as keyof typeof party.me.capabilities] === 'locked';
	const endLock = $derived.by(() => {
		if (!locked('night') || !host) return null;
		const by = party.personView(host.by.singerId);
		return by ? { by } : null;
	});
	const waiting = $derived(party.lineOrder.length);
	// D-17: Show the night only between songs, once a song is sung; the server checks both again.
	const showNightWhy = $derived(
		party.now || waiting > 0 ? a.showNightBusy : !party.recap?.songs ? a.showNightEmpty : undefined
	);
	// C-24 for End the night and Show the night (one `night` lock): an event sheet with no entry (AR-34), loaded on the
	// tap (AR-08), titled for the row tapped.
	const lockedSheet = lazySheet('locked', () => import('$lib/components/enc/sheet/ResponsiveSheet.svelte'));
	let lockedOpen = $state(false);
	let lockedLabel = $state<string>(t.host.control.night.label);
	const openNightLock = (label: string) => () =>
		void lockedSheet.load().then(() => {
			lockedLabel = label;
			lockedOpen = true;
		});

	// H-10 §1: Feature a crate is a sheet over this page on its own shallow entry (AR-32), loaded when it opens (AR-08);
	// with crates locked it is C-24 instead.
	const featureSheet = lazySheet('feature-crate', () => import('./FeatureCrateSheet.svelte'));
	const featureOpen = $derived(page.state.sheet === 'feature-crate');
	$effect(() => {
		if (featureOpen) void featureSheet.load();
	});
	// D-32 `?state=feature`: a fixture build opens the sheet on load, for H-10's parity pairs (as PartyTakeHost's).
	let askedFeature = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	afterNavigate(() => {
		if (!askedFeature) return;
		askedFeature = false;
		if (page.url.searchParams.get('state')?.split(',').includes('feature'))
			setTimeout(() => openSheet('', 'feature-crate'));
	});
	// H-09's parity pairs: End the night's confirm, the moments' one confirm row.
	pressOnLoad('confirm-endnight', '[data-region="room-moments"] button[aria-haspopup="dialog"]', () => party.room);
	// G-36 §8's admin door, as from Help, over this page (RoomShell mounts it); the row's value is the admin (R5-49).
	function onDoorRow(e: MouseEvent): void {
		e.preventDefault();
		if (page.state.sheet !== ADMIN_DOOR) openSheet('', ADMIN_DOOR);
	}
	function onFeatureRow(e: MouseEvent): void {
		e.preventDefault();
		if (locked('crates')) openLocked('crates');
		else openSheet('', 'feature-crate');
	}
</script>

<div class="hub-areas" data-region="room-hub-areas">
	<!-- No Host group: the host card above is the one Take host or Host controls (lean rule 5); the split view's area
	  list keeps its Host row. -->
	{#each groups as g (g.id)}
		<SettingsGroup title={g.title}>
			{#each g.areas as area (area.href)}
				{@const v = values[area.href] ?? {}}
				<SettingsRow
					label={area.label}
					helper={v.helper}
					icon={AREA_ICONS[area.icon]}
					control={{
						kind: 'navigate',
						href: area.href,
						...(locked(area.control)
							? { tag: { variant: 'neutral', icon: Lock, label: t.room.shell.areaLocked } }
							: v.tag
								? { tag: v.tag }
								: { value: v.value })
					}}
				/>
			{/each}
		</SettingsGroup>
	{/each}
	<div class="moments" data-region="room-moments">
		<SettingsGroup title={a.group.moments}>
			<SettingsRow
				label={a.featureCrate}
				helper={featuredName
					? t.crate.feature.now(featuredName)
					: party.room?.featuredCrateId
						? t.crate.feature.onEveryPhone
						: t.crate.feature.none}
				icon={Star}
				control={{
					kind: 'navigate',
					href: '/room',
					onnavigate: onFeatureRow,
					...(locked('crates') ? { tag: { variant: 'neutral', icon: Lock, label: t.room.shell.areaLocked } } : {})
				}}
			/>
			<SettingsRow
				label={a.showNight}
				helper={a.showNightHint}
				icon={Screen}
				lock={endLock}
				onlocked={openNightLock(a.showNight)}
				disabledReason={showNightWhy}
				control={{ kind: 'action', onselect: showNight }}
			/>
			<SettingsRow
				label={a.endNight}
				icon={Moon}
				lock={endLock}
				onlocked={openNightLock(t.host.control.night.label)}
				control={{
					kind: 'destructive',
					confirm: {
						title: t.confirm.endNight.title,
						body: t.confirm.endNight.body(waiting),
						confirmLabel: t.confirm.endNight.yes,
						loadingLabel: t.confirm.endNight.ending,
						icon: Moon,
						// H-09 §3: One more song, then end, only with songs waiting.
						alt: waiting > 0 ? { label: t.confirm.endNight.alt, icon: Mic, onselect: lastSong } : undefined,
						onconfirm: endNight,
						// §5: offline both wait (AT-11); a `locked` answer opens C-24 (#4929).
						offline: party.connection !== 'online',
						onlocked: openNightLock(t.host.control.night.label)
					}
				}}
			/>
		</SettingsGroup>
	</div>
	<!-- The split view's is RoomAreas', so this one hides there with the other groups. -->
	<SettingsGroup title={a.group.box}>
		<SettingsRow
			label={t.you.help.adminLabel}
			icon={Info}
			control={{ kind: 'navigate', href: '/admin', onnavigate: onDoorRow, value: party.room?.boxAdmin?.firstName }}
		/>
	</SettingsGroup>
</div>

{#if featureSheet.component}
	<featureSheet.component open={featureOpen} onclose={closeOverlay} />
{/if}

{#if lockedSheet.component}
	<lockedSheet.component
		open={lockedOpen}
		title={t.host.locked.title(lockedLabel)}
		size="auto"
		onclose={() => (lockedOpen = false)}
		data-region="locked"
	>
		<p>{t.host.locked.body(hostName)}</p>
	</lockedSheet.component>
{/if}

<style>
	/* The groups follow one another, each heading `xs` below the card above it (the prototype's `.crareas`). */
	.hub-areas {
		display: grid;
		min-width: 0;
	}
	.moments {
		display: contents;
	}
</style>
