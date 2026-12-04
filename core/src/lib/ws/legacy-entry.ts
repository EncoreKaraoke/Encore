// shim: legacy-adapter. A turn whose song failed is `picking` now (D-11) and counts `retries`; the old screens read
// it as a held `queued` turn with `playFailed`/`playFailures`. Applied where the old stores take entries in.
// Apart from legacy-adapter.ts so /tv, which reads it too, never loads the phone shims and their copy catalogue.
// Relative, not `$lib`: the server loads legacy-adapter.ts, which re-exports this, at runtime.
import { MAX_RETRIES, type QueueEntry } from '../contract';

// Optional, as an optimistic row the phone minted itself carries neither until the server's copy lands.
export type LegacyEntry = QueueEntry & { playFailed?: boolean; playFailures?: number };

export function legacyEntry(e: QueueEntry): LegacyEntry {
	return e.status === 'picking'
		? { ...e, status: 'queued', playFailed: true, playFailures: e.retries ?? 0 }
		: { ...e, playFailed: false, playFailures: e.retries ?? 0 };
}

/** shim: legacy-adapter. The old screens have no stepped-out turn (D-37): one is off the line, so they never see it. */
export function legacyEntries(entries: readonly QueueEntry[]): LegacyEntry[] {
	return entries.filter((e) => !e.outAt).map(legacyEntry);
}

/** The old screens' Try again: a held turn under the limit, read off the shimmed fields. */
export function legacyCanRetry(e: Pick<LegacyEntry, 'playFailed' | 'playFailures'>): boolean {
	return !!e.playFailed && (e.playFailures ?? 0) < MAX_RETRIES;
}
