// shortcut: old-UI shim for D-01 (DL-BLD-38, the one sanctioned server-side transitional field), deleted by phase 9
// (ENC-CLN-001). The app no longer reads it: the old stores went with #2177. Its readers left are the Playwright
// probes' raw sockets (tests/playwright/world/frames.ts `legacyEvents`), which move onto `d` before the field goes.
// Types only, relative imports only: the server writes these frames.

import type { ServerEvent } from '../contract/core/events';
import type { ServerFrame } from '../contract/socket';

/** Today's events for the old stores, riding a snapshot or delta frame: same frame, same rev, same redaction. */
export type LegacyFrame =
	| (Extract<ServerFrame, { t: 'snapshot' }> & { legacy?: ServerEvent[] })
	| (Extract<ServerFrame, { t: 'delta' }> & { legacy?: ServerEvent[] });
