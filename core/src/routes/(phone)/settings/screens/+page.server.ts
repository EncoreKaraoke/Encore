// The Screens page: a Party page, anyone joined; acting on a screen is the `screens` room control (D-02). The first
// list comes with the page, so it paints whole; the page polls /api/room/screens for changes after that.
import type { PageServerLoad } from './$types';
import QRCode from 'qrcode';
import { getApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { roomGate } from '$lib/server/rooms/room-gate';
import { partyGate } from '$lib/server/settings-gate';
import { joinOrigin, typedOrigin } from '$lib/server/public-origin';
import { legacyScreenRows } from '$lib/ws/legacy-adapter';
import { joinAddressLabel } from '$lib/tv/join-address';

export const load: PageServerLoad = async (event) => {
	partyGate(event);
	const app = getApp();
	const screens = app.screens;
	// Where another screen opens the TV, as the TV's own QR advertises its join address.
	const origin = joinOrigin(event.request, event.url);
	return {
		// shim: legacy-adapter. The old page asks the same room gate the server answers with, so a phone the host
		// locked out (or not joined) is not offered what it would be refused; the redesign reads `me.capabilities`.
		canAct: roomGate(app, joinedSingerId(event.cookies), 'screens').ok,
		// shim: legacy-adapter. The old rows, less the screens taken out tonight (D-41 keeps them in `screens()`).
		screens: screens ? legacyScreenRows(screens.screens(), screens.list()) : [],
		midSong: screens?.midSong() ?? false,
		tvAddress: `${joinAddressLabel(typedOrigin(origin))}/tv`,
		// Add screen's QR, in the TV's own colours.
		tvQr: await QRCode.toDataURL(`${origin}/tv`, {
			margin: 1,
			width: 240,
			color: { dark: '#0b0b12', light: '#ffffff' }
		})
	};
};
