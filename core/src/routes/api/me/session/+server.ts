// D-35 DELETE /api/me/session {} -> ApiOk<{}>: Log out (G-37), a kept phone's. Only this device's row and its
// `encore_device` cookie go: the person, their playlists and nights stay, and so does tonight's singer session, no
// longer theirs (the room reads a linked session as kept). Songs already sung keep their person.
import type { RequestHandler } from '@sveltejs/kit';
import { isEmptyRequest } from '$lib/contract/nights';
import { apiFail, apiOk } from '$lib/server/http/api';
import { asHistoryCaller, BAD, readBody } from '$lib/server/nights/http';
import { clearDeviceCookie, readDevice } from '$lib/server/people/keep';

export const DELETE: RequestHandler = (event) =>
	asHistoryCaller(event, 'kept', async (app, { me }) => {
		const body = await readBody(event.request);
		if (body === BAD || !isEmptyRequest(body)) return apiFail(400, 'bad_request');
		const device = readDevice(app, event.cookies, event);
		if (device) app.people.deleteDevice(device.deviceId);
		clearDeviceCookie(event.cookies, event);
		app.singers.unlinkPerson(me.id);
		return apiOk({});
	});
