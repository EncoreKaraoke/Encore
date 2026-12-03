// The Screens page: a Party page, anyone joined; only the host removes a screen. The first list comes with the page,
// so it paints whole; the page polls /api/screens for changes after that.
import type { PageServerLoad } from './$types';
import QRCode from 'qrcode';
import { getApp } from '$lib/server/app';
import { partyGate } from '$lib/server/settings-gate';
import { joinOrigin, typedOrigin } from '$lib/server/public-origin';
import { visibleScreens } from '$lib/server/rooms/screen-removals';
import { joinAddressLabel } from '$lib/tv/join-address';

export const load: PageServerLoad = async (event) => {
	const { host } = partyGate(event);
	const screens = getApp().screens;
	// Where another screen opens the TV, as the TV's own QR advertises its join address.
	const origin = joinOrigin(event.request, event.url);
	return {
		host,
		screens: screens ? visibleScreens(screens) : [],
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
