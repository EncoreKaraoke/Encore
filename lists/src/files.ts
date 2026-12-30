// The lists service's files in its data directory (#6104): each one JSON, read once, written whole (a second after
// the last change, or on `flush`) or not at all, mode 0600. A file that doesn't parse reads as empty.
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

export interface JsonFile {
	/** What the file holds now; undefined for no file or one that doesn't parse. Read once, at start. */
	read(): unknown;
	/** Writes `value` soon. The last value written wins. */
	write(value: unknown): void;
	/** Writes the pending value now. */
	flush(): void;
}

export function jsonFile(file: string, delayMs = 1000): JsonFile {
	let pending: { value: unknown } | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const flush = () => {
		clearTimeout(timer);
		timer = undefined;
		if (!pending) return;
		const tmp = `${file}.tmp-${process.pid}`;
		writeFileSync(tmp, JSON.stringify(pending.value), { mode: 0o600 });
		// A tmp left by a crash keeps its old mode through writeFileSync: set it.
		chmodSync(tmp, 0o600);
		renameSync(tmp, file);
		pending = undefined;
	};
	return {
		read: () => {
			try {
				return JSON.parse(readFileSync(file, 'utf8'));
			} catch {
				return undefined;
			}
		},
		write: (value) => {
			pending = { value };
			timer ??= setTimeout(() => {
				try {
					flush();
				} catch {
					// A full or read-only disk costs the file, never the service; the next write tries again.
					console.warn(`[lists] could not write ${basename(file)}`);
				}
			}, delayMs);
			timer.unref?.();
		},
		flush
	};
}
