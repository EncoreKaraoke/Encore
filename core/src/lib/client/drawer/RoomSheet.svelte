<!-- C1f RoomSheet (02 C1f, H-05 §3-§4) on ResponsiveSheet (C9): Room settings with its "to fix" badge; the host row
  (Host controls to C-23 at /room/host; "{name} is the host" or Take host to C-22 by `ontakehost`); and, under Tonight, End
  the night with the H-09 confirm. The ‹ back to the drawer shows on phone and tablet only (R3-18). -->
<script lang="ts">
	import type { LockView } from '$lib/party/types';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import { t } from '$lib/copy';

	type HostState = { kind: 'me' } | { kind: 'other'; name: string; quiet: boolean } | { kind: 'none' };
	interface Props {
		open: boolean;
		host: HostState;
		/** Room controls the host has locked. */
		locks: number;
		/** Setup checks to fix on this phone (D-13). */
		warnCount: number;
		/** Who locked End the night, when it is locked. */
		endLock?: LockView | null;
		/** Songs still waiting, for the confirm's body and its "One more song" choice (H-09). */
		waiting: number;
		/** H-09 §5: End now and One more song wait, saying why. */
		offline?: boolean;
		onback: () => void;
		/** The ‹'s label; "Back to the drawer" unless there is no drawer under the sheet. */
		backLabel?: string;
		onclose: () => void;
		onendnight: () => Promise<void>;
		/** "One more song, then end" (H-09); without it the confirm offers only End now. */
		onlastsong?: () => Promise<void>;
		/** Opens C-24 for the locked End the night. */
		onlocked: () => void;
		/** Lets the screen route the rows' links (/room, /room/host) itself. */
		onnavigate?: (e: MouseEvent) => void;
		/** The host row when you're not the host: C-22 Take host replaces this sheet (C-22 §1). */
		ontakehost?: () => void;
	}
	let {
		open = $bindable(),
		host,
		locks,
		warnCount,
		endLock = null,
		waiting,
		offline = false,
		onback,
		backLabel = t.room.sheet.back,
		onclose,
		onendnight,
		onlastsong,
		onlocked,
		onnavigate,
		ontakehost
	}: Props = $props();

	function onHostRow(e: MouseEvent): void {
		if (host.kind === 'me' || !ontakehost) return onnavigate?.(e);
		e.preventDefault();
		ontakehost();
	}

	const s = t.room.sheet;
	const hostRow = $derived(
		host.kind === 'me'
			? { label: s.hostControls, helper: locks ? s.nLocked(locks) : undefined, icon: Host }
			: host.kind === 'other'
				? { label: s.otherHost(host.name), helper: host.quiet ? s.otherQuiet : undefined, icon: Lock }
				: { label: s.takeHost, helper: undefined, icon: Host }
	);
	const endNight = $derived({
		title: t.confirm.endNight.title,
		body: t.confirm.endNight.body(waiting),
		confirmLabel: t.confirm.endNight.yes,
		loadingLabel: t.confirm.endNight.ending,
		icon: Moon,
		// R4B-15: the row is quiet with a red icon and no chevron; the confirm's button is the red one.
		danger: true,
		alt: waiting > 0 && onlastsong ? { label: t.confirm.endNight.alt, icon: Mic, onselect: onlastsong } : undefined,
		onconfirm: onendnight,
		offline,
		// A `locked` answer (the host locked it after the confirm opened) opens C-24 (H-09 §5).
		onlocked
	});
</script>

<ResponsiveSheet
	bind:open={open}
	title={s.title}
	subtitle={host.kind === 'me' ? s.youHost : undefined}
	onclose={onclose}
	back={{ label: backLabel, onclick: onback }}
	data-room-sheet={host.kind}
>
	{#snippet tag()}
		{#if host.kind === 'me'}<Tag variant="host" label={t.room.hostTag} />{/if}
	{/snippet}
	<div class="groups">
		<SettingsGroup>
			<SettingsRow
				label={s.settings}
				icon={warnCount ? Alert : Settings}
				control={{ kind: 'navigate', href: '/room', badge: warnCount ? s.toFix(warnCount) : undefined, onnavigate }}
			/>
			<SettingsRow
				label={hostRow.label}
				helper={hostRow.helper}
				icon={hostRow.icon}
				badge={host.kind === 'me' ? t.room.hostTag : undefined}
				control={{ kind: 'navigate', href: '/room/host', onnavigate: onHostRow }}
			/>
		</SettingsGroup>
		<SettingsGroup title={s.tonight}>
			<SettingsRow
				label={s.endNight}
				icon={Moon}
				lock={endLock}
				onlocked={onlocked}
				control={{ kind: 'destructive', confirm: endNight }}
			/>
		</SettingsGroup>
	</div>
</ResponsiveSheet>

<style>
	/* The prototype's `.sbody` gap between the groups (H-05). */
	.groups {
		display: grid;
		gap: var(--enc-space-base);
	}
</style>
