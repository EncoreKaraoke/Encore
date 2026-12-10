// The room's host as host rows and cards read it (hub.ts `hostNow`): a quiet host's locks lift at `opensAt` on core's
// clock, so this reads again at that moment, not at the next minute's tick (#4935, #5018). Call it in a component's
// setup, as it owns an effect.
import type { HostState } from '$lib/contract';
import { party } from '$lib/party/store.svelte';
import { hostNow } from './hub';

export function liveHost(): { readonly current: HostState | null } {
	let now = $state(party.serverNow());
	$effect(() => {
		const at = party.room?.host?.away?.opensAt;
		if (!at) return;
		const ms = Date.parse(at) - party.serverNow();
		if (ms <= 0) return void (now = party.serverNow());
		const id = setTimeout(() => (now = party.serverNow()), ms + 1);
		return () => clearTimeout(id);
	});
	return {
		get current() {
			return hostNow(party.room?.host ?? null, now);
		}
	};
}
