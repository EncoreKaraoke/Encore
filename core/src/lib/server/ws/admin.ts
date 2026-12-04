// role=admin sockets: no admin channel yet (D-45, ENC-API-092), so one is refused before it hears anything.

import { ADMIN_REFUSED_CLOSE_CODE } from '../../contract/socket';
import type { Ws } from './socket-data';

export function refuseAdmin(ws: Ws): void {
	ws.data.refused = true;
	ws.close(ADMIN_REFUSED_CLOSE_CODE, 'no admin channel');
}
