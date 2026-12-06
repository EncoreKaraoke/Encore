// A-21 About this box: admin only (the layout gate first, then the host check).
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { aboutOf } from '$lib/server/admin/about';
import { requireHost } from '$lib/server/host-gate';

declare const __APP_VERSION__: string | undefined;

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
	const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
	return { about: aboutOf(version, getApp().hostKey.mintedKey() === null) };
};
