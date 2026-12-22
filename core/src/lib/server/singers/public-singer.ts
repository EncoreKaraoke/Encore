// A singer as the wire sees it. Its own module, so routes read it without reaching into the repository (#5852).

import type { Singer } from '../../contract';
import type { StoredSinger } from './repository';

/** The wire shape: no token, and none of the server-side keys. */
export function publicSinger(s: Singer | StoredSinger): Omit<Singer, 'sessionToken'> {
	const { sessionToken: _t, roomId: _r, personId: _p, ...rest } = s as Partial<StoredSinger> & Singer;
	return rest;
}
