// The area rows' icons (C-01 §4 Area list), shared by the split view's nav and the hub's own list.
import type { Component } from 'svelte';
import Bolt from '$lib/components/enc/icons/Bolt.svelte';
import Browse from '$lib/components/enc/icons/Browse.svelte';
import Check from '$lib/components/enc/icons/Check.svelte';
import Guide from '$lib/components/enc/icons/Guide.svelte';
import Host from '$lib/components/enc/icons/Host.svelte';
import Mic from '$lib/components/enc/icons/Mic.svelte';
import Moon from '$lib/components/enc/icons/Moon.svelte';
import People from '$lib/components/enc/icons/People.svelte';
import Qr from '$lib/components/enc/icons/Qr.svelte';
import Queue from '$lib/components/enc/icons/Queue.svelte';
import type { AreaIcon } from './areas';

export const AREA_ICONS: Record<AreaIcon, Component> = {
	check: Check,
	queue: Queue,
	moon: Moon,
	people: People,
	host: Host,
	mic: Mic,
	bolt: Bolt,
	qr: Qr,
	guide: Guide,
	browse: Browse
};
