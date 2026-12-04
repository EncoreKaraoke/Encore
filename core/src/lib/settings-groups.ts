// D-03: which `PUT /api/admin/{group}` writes each global field (today's `PUT /api/settings`, split in place). Shared
// by the server routes ($lib/server/admin-settings) and the old Server page's write (settings-writes.svelte.ts). The
// model settings are the model profile's own route, `/api/admin/profile` (D-15).
// shortcut: today's flat field names; D-46 gives each group its own shape and retires this map.
import type { GlobalSettings } from '$lib/contract';

export const GLOBAL_SETTINGS_GROUPS = {
	network: ['joinOrigin'],
	rules: ['maxProcessesPerSinger', 'maxPhones']
} as const satisfies Record<string, readonly (keyof GlobalSettings)[]>;

export type GlobalSettingsGroup = keyof typeof GLOBAL_SETTINGS_GROUPS;
