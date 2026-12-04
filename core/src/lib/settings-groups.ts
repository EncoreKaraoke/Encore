// D-03: which `PUT /api/admin/{group}` writes each global field (today's `PUT /api/settings`, split in place). Shared
// by the server routes ($lib/server/admin-settings) and the old Server page's write (settings-writes.svelte.ts).
// shortcut: today's flat field names; D-15 and D-46 give each group its own shape and retire this map.
import type { GlobalSettings } from '$lib/contract';

export const GLOBAL_SETTINGS_GROUPS = {
	network: ['joinOrigin'],
	rules: ['maxProcessesPerSinger', 'maxPhones'],
	profile: [
		'defaultEngine',
		'defaultModel',
		'enqueueUpgrade',
		'upgradeEngine',
		'upgradeModel',
		'defaultFetcher',
		'asrModel',
		'syncMode'
	]
} as const satisfies Record<string, readonly (keyof GlobalSettings)[]>;

export type GlobalSettingsGroup = keyof typeof GLOBAL_SETTINGS_GROUPS;
