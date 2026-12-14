// The TV's store for what its socket itself writes (`PartyClient`'s `store`): the connection, rev, retry time and
// clock offset. The room goes to the screen's own store (`tv-store`), so the TV has no use for the phone's PartyStore.
import type { TvChannelStore } from '$lib/party/client';

export const link: TvChannelStore = $state({
	connection: 'connecting',
	rev: 0,
	retryAt: null,
	clockOffsetMs: 0,
	catchingUp: false
});
