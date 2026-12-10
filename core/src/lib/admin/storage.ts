// A-13 Storage's pure parts: the sub line, sizes as the prototype writes them, and the meter. The numbers are the
// snapshot's `storage`, the same the phones' "Room for new songs" check reads (AR-12, R4B-04).
import { t } from '$lib/copy/en-admin';
import { SEP } from '$lib/copy/sep';
import type { StorageInfo } from '$lib/contract/admin-http';

const st = t.admin.storage;
type Storage = Omit<StorageInfo, 'parts' | 'clearPreview'>;

/** "52.2 GB", or "320 MB" under a gigabyte (admin.js). */
export const sizeText = (gb: number): string => (gb < 1 ? `${Math.round(gb * 1000)} MB` : `${gb.toFixed(1)} GB`);

/** A part's size from its bytes, MB under a gigabyte, so 30 MB of lyrics doesn't read "0 MB" (#5202). */
export const bytesText = (bytes: number): string => sizeText(bytes / 1e9);

/** §5's sub line; with no cap it drops "of the {cap} GB cap", and a disk that fills first says so (§11). */
export function subText(s: Storage): string {
	// §5 as admin.js writes it: "127.2 of the 150 GB cap", "214 GB free": used keeps its decimal, a whole free GB doesn't.
	const trim = (n: number) => String(+n.toFixed(1));
	const [free, used, disk] = [trim(s.freeGb), s.usedGb.toFixed(1), trim(s.diskFreeGb)];
	if (s.capGb == null) return st.subNoCap(free, s.songsRoom, used);
	const line = st.sub(free, s.songsRoom, used, s.capGb, disk);
	return s.diskFreeGb < s.capGb - s.usedGb ? `${line}${SEP}${st.diskFirst}` : line;
}

/** How much of the cap is used, 0-100; null with no cap (no meter). */
export const meterPct = (s: Storage): number | null =>
	s.capGb ? Math.min(100, Math.round((s.usedGb / s.capGb) * 100)) : null;

/** Bytes as the GB the toasts show, one decimal, rounded as the server rounds its own figures (storage.ts `gb`). */
export const gbOf = (bytes: number): string => (Math.round((bytes / 1e9) * 10) / 10).toFixed(1);
