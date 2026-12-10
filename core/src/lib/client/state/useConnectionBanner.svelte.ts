// S-01's banner on the phone. The timing itself (3 s, then "Connected again" for 2 s) is $lib/party/connection-banner,
// which admin's banner shares (ADM-SH-21).
import { ConnectionBannerTimer, type BannerShow } from '$lib/party/connection-banner.svelte';

export {
	CONNECTED_MS,
	ConnectionBannerTimer,
	isTrouble,
	SHOW_AFTER_MS,
	type BannerShow
} from '$lib/party/connection-banner.svelte';

/** What the Now bar pill shows for the banner's state (02 C1): the pill and the banner change together. */
export const pillConnection = (s: BannerShow): 'online' | 'reconnecting' | 'back' =>
	s === 'offline' ? 'reconnecting' : s === 'back' ? 'back' : 'online';

/** The page's one banner state, like its one PartyClient (AR-18): it outlives either group's shell, so moving between
 *  (client) and (moment) mid-trouble keeps its 3 s count. The Now bar reads the same value (`pillConnection`). */
export const connectionBanner = new ConnectionBannerTimer();

/** `trouble`: the socket isn't online (`isTrouble(party.connection)`), or, before joining, the page's own check. */
export function useConnectionBanner(trouble: () => boolean, held = false): { readonly showFor: BannerShow } {
	$effect(() => connectionBanner.set(trouble(), held));
	return {
		get showFor() {
			return connectionBanner.showFor;
		}
	};
}
