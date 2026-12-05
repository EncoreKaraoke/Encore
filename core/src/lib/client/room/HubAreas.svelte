<!-- C-01 §4 area list on the hub: Host, The party, The TV, Tonight's moments and The box, as C13 settings rows with
  their helpers and values. A locked area shows "Locked" and still opens (its page shows the C-24 plate); End the
  night asks first (H-09), or says it's locked (C-24). Hidden in the split view, where RoomAreas is the list.
  shortcut: Feature a crate waits for H-10 (#2072), and The box's Server admin row for G-36's sheet (its label also
  trips AR-38's no-"server" rule for guest copy, a spec conflict to settle first). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { device } from '$lib/client/device.svelte';
	import { hostStateOf } from '$lib/client/drawer/controls';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import { areaGroups } from './areas';
	import { AREA_ICONS } from './area-icons';
	import { areaValues, locksOf } from './hub';
	import { endNight, lastSong } from './end-night';

	const a = t.room.areas;
	const s = t.room.sheet;
	const groups = areaGroups(false);

	const meId = $derived(party.me?.singerId);
	const host = $derived(party.room?.host ?? null);
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	const who = $derived(hostStateOf(host, meId, () => hostName));
	const locks = $derived(locksOf(host).length);
	const values = $derived(
		party.room
			? areaValues(party.room, [...party.people.values()], toFixOf(party.room, device.hiddenOn(party.room.nightId)))
			: {}
	);
	const locked = (control: string | null) =>
		control !== null && party.me?.capabilities[control as keyof typeof party.me.capabilities] === 'locked';
	const hostRow = $derived(
		who.kind === 'me'
			? { label: s.hostControls, helper: locks ? s.hostLocked(locks) : s.hostNone, icon: Host }
			: who.kind === 'other'
				? {
						label: s.otherHost(who.name),
						helper: s.otherHostHint(locks) + (who.quiet ? s.quietSuffix : ''),
						icon: Lock
					}
				: { label: s.takeHost, helper: s.takeHostHint, icon: Host }
	);
	// C-22 opens over this page as a shallow entry (AR-32); the (client) layout mounts it.
	function onHostRow(e: MouseEvent): void {
		if (who.kind === 'me') return;
		e.preventDefault();
		openSheet('', 'take-host');
	}

	const endLock = $derived.by(() => {
		if (!locked('night') || !host) return null;
		const by = party.personView(host.by.singerId);
		return by ? { by } : null;
	});
	const myName = $derived((meId && party.people.get(meId)?.firstName) || t.state.someone);
	const waiting = $derived(party.lineOrder.length);
	// C-24 for End the night: an event sheet with no entry (AR-34), loaded on the tap (AR-08).
	const lockedSheet = lazySheet('locked', () => import('$lib/components/enc/sheet/ResponsiveSheet.svelte'));
	let lockedOpen = $state(false);
</script>

<div class="hub-areas" data-region="room-hub-areas">
	<SettingsGroup title={a.group.host}>
		<SettingsRow
			label={hostRow.label}
			helper={hostRow.helper}
			icon={hostRow.icon}
			badge={who.kind === 'me' ? t.room.hostTag : undefined}
			control={{ kind: 'navigate', href: '/room/host', onnavigate: onHostRow }}
		/>
	</SettingsGroup>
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
	<SettingsGroup title={a.group.moments}>
		<SettingsRow
			label={a.endNight}
			helper={a.endNightHint}
			icon={Moon}
			lock={endLock}
			onlocked={() => void lockedSheet.load().then(() => (lockedOpen = true))}
			control={{
				kind: 'destructive',
				confirm: {
					title: t.confirm.endNight.title,
					body: t.confirm.endNight.body(waiting),
					confirmLabel: t.confirm.endNight.yes,
					icon: Moon,
					// H-09 §3: One more song, then end, only with songs waiting.
					alt: waiting > 0 ? { label: t.confirm.endNight.alt, icon: Mic, onselect: lastSong } : undefined,
					onconfirm: () => endNight(myName)
				}
			}}
		/>
	</SettingsGroup>
</div>

{#if lockedSheet.component}
	<lockedSheet.component
		open={lockedOpen}
		title={t.host.locked.title(t.host.control.night.label)}
		size="auto"
		onclose={() => (lockedOpen = false)}
		data-region="locked"
	>
		<p>{t.host.locked.body(hostName)}</p>
	</lockedSheet.component>
{/if}

<style>
	.hub-areas {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
</style>
