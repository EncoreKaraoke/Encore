// The phone's one socket (AR-09, AR-18): (client) and (moment) both call connectParty(), and openParty hands the
// second call the first client, already open, so moving between the groups never redials.
import { openParty, type PartyClient } from '$lib/party/client';
import { createCoalescer } from '$lib/party/coalesce';
import { party } from '$lib/party/store.svelte';
import { buzzYouUp } from '$lib/client/turn/buzz.svelte';

/** The coalescer's window (01 §4.4). */
const COALESCE_MS = 250;

export function connectParty(): PartyClient {
	return openParty({
		role: 'phone',
		store: party,
		coalesce: (apply) => createCoalescer(COALESCE_MS, apply),
		onYouUp: buzzYouUp
	});
}
