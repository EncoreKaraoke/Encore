// OD-10 (was OPEN-Q8): the phone's two buzzes, only while the page is open, wired to the store and navigator. Gated
// on the device's Buzz switch (G-35), `navigator.vibrate` and a page the user has touched; reduced motion does not stop
// it (DESIGN.md › ignition). Mounted by EncShell, so (client) and (moment) both carry it. See 01 §6.3.
import { browser } from '$app/environment';
import { device } from '$lib/client/device.svelte';
import { party } from '$lib/party/store.svelte';
import { createBuzz } from './buzz';

const buzz = createBuzz({
	vibrate: browser && typeof navigator.vibrate === 'function' ? navigator.vibrate.bind(navigator) : undefined,
	allowed: () => device.buzz && (navigator.userActivation?.hasBeenActive ?? true)
});

/** PartyClient's `onYouUp`. The server sends `turn.you-up` only to the phones the turn is mine for (03 D-37). */
export function buzzYouUp(turnId: string): void {
	buzz.youUp(turnId);
}

/** G-27 §6, NEW-08: a cheer's tick, the `n`th of its combo, on the same Buzz switch. */
export function buzzCheer(n: number): void {
	buzz.cheer(n);
}

/** Watches your turns' places for the shell. */
export function useBuzz(): void {
	$effect(() => {
		for (const id of party.myTurns) buzz.place(id, party.turns.get(id)?.place ?? null);
	});
}
