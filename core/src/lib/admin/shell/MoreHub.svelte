<!-- 00-shell §5.5: the More tab's root, headed "Settings": every admin area that isn't Status, Box or Songs, as C13
  navigate rows with the nav's badges. A row carries a helper line only when it is data (lean): Storage's space left
  and Rooms' host. At ≥ 60em the same page renders (it isn't in the nav). -->
<script lang="ts">
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow, { type SettingsControl } from '$lib/components/enc/settings/SettingsRow.svelte';
	import Cloud from '$lib/components/enc/icons/Cloud.svelte';
	import Disk from '$lib/components/enc/icons/Disk.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import Screen from '$lib/components/enc/icons/Screen.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import { t } from '$lib/copy/en-admin';
	import { badgesOf, inputOf, type Badge } from '../pulse';
	import { adminStore as s } from '../store.svelte';

	const badges = $derived(badgesOf(inputOf(s)));
	const m = t.admin.more;
	const rows = t.admin.shell.rows;

	const nav = (href: string, badge?: Badge): SettingsControl => ({
		kind: 'navigate',
		href,
		...(badge && { tag: { variant: badge.level, label: badge.text } })
	});
	const free = $derived(s.storage?.freeGb != null ? s.storage.freeGb.toFixed(1) : null);
</script>

<!-- Level 2: the groups sit right under the page's "Settings" h1. -->
<SettingsGroup title={m.groups.making} level={2}>
	<SettingsRow icon={Settings} label={rows.profile} control={nav('/admin/profile')} />
	<SettingsRow icon={Queue} label={rows.rules} control={nav('/admin/rules')} />
	<SettingsRow icon={Cloud} label={rows.sources} control={nav('/admin/sources')} />
</SettingsGroup>
<SettingsGroup title={m.groups.box} level={2}>
	<SettingsRow
		icon={Disk}
		label={rows.storage}
		helper={free ? m.storage(free) : undefined}
		control={nav('/admin/storage', badges.storage)}
	/>
	<SettingsRow icon={Wifi} label={rows.network} control={nav('/admin/network', badges.network)} />
	<SettingsRow icon={Screen} label={rows.tvExtras} control={nav('/admin/tv-extras', badges.tvExtras)} />
	<SettingsRow icon={Info} label={m.about} control={nav('/admin/about')} />
</SettingsGroup>
<SettingsGroup title={m.groups.people} level={2}>
	<SettingsRow icon={People} label={rows.accounts} control={nav('/admin/accounts')} />
	<SettingsRow
		icon={Mic}
		label={rows.rooms}
		helper={s.room?.hostName ? m.rooms(s.room.hostName) : m.noHost}
		control={nav('/admin/rooms')}
	/>
</SettingsGroup>
<SettingsGroup title={m.groups.access} level={2}>
	<SettingsRow icon={Lock} label={rows.access} control={nav('/admin/access')} />
	<SettingsRow icon={Key} label={m.key} control={nav('/admin/key')} />
</SettingsGroup>
<SettingsGroup title={m.groups.later} level={2}>
	<SettingsRow icon={Star} label={rows.tags} control={nav('/admin/tags')} />
</SettingsGroup>
