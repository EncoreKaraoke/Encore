// shortcut: old-UI shim for D-01 (DL-BLD-38, the one sanctioned server-side transitional field), deleted by phase 9
// (ENC-CLN-001). Each switch PR stops the `legacy` events only its screens read. Types only, relative imports
// only: the server writes these frames and `legacy-adapter.ts` is their only reader (a test pins that).

import type { ServerEvent } from '../contract/core/events';
import type { ServerFrame } from '../contract/socket';

/** Today's events for the old stores, riding a snapshot or delta frame: same frame, same rev, same redaction. */
export type LegacyFrame =
	| (Extract<ServerFrame, { t: 'snapshot' }> & { legacy?: ServerEvent[] })
	| (Extract<ServerFrame, { t: 'delta' }> & { legacy?: ServerEvent[] });
