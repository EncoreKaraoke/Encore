// shim: legacy-adapter. Which `PUT /api/admin/{group}` (D-46) the old Server page's write (settings-writes.svelte.ts)
// sends each of its global fields to; that write translates the field names. The model settings are the profile's own
// route, `/api/admin/profile` (D-15). The Admin switch PRs (A-14, A-16) delete it with the old page.
import type { GlobalSettings } from '$lib/contract';

export const GLOBAL_SETTINGS_GROUPS = {
	network: ['joinOrigin'],
	rules: ['maxProcessesPerSinger', 'maxPhones']
} as const satisfies Record<string, readonly (keyof GlobalSettings)[]>;

export type GlobalSettingsGroup = keyof typeof GLOBAL_SETTINGS_GROUPS;
