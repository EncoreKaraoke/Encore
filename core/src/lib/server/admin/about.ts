// A-21 About this box: the version and the settings only the server's environment sets, read only. Whether the admin
// key is fixed, never the key.
import { resolve } from 'node:path';
import { dataDir } from '../db';
import { mediaRoot } from '../media/paths';
import { retentionCapBytes } from '../media/retention';
import { configuredOrigin } from '../public-origin';

export interface About {
	version: string;
	/** HOST:PORT, with server.ts's own defaults. */
	listens: string;
	/** ENCORE_PUBLIC_ORIGIN, or null when unset or unusable. */
	join: string | null;
	data: string;
	media: string;
	keyFixed: boolean;
	/** ENCORE_MEDIA_MAX_GB, or null for no cap. */
	capGb: number | null;
}

export function aboutOf(version: string, keyFixed: boolean): About {
	const cap = retentionCapBytes();
	return {
		version,
		listens: `${process.env.HOST ?? '0.0.0.0'}:${process.env.PORT ?? 3000}`,
		join: configuredOrigin(),
		data: resolve(dataDir()),
		media: mediaRoot(),
		keyFixed,
		capGb: cap === null ? null : cap / 1e9
	};
}
