// What a worker frame may carry, checked before the hub reads it, and the frame core sends when it takes a job back.
// Split out of `worker-hub.ts` (#5852). See docs/ARCHITECTURE.md §7.
//
// Validates an inbound frame BEFORE anything reads a field off it. This family carries DISPATCH
// AUTHORITY and any token holder can send it, so a malformed
// frame must never throw out of the socket handler. Returns an error string, or null when shape-safe.

import type { Job, JobEvent, WorkerCommand } from '../../contract';
import { capText } from '../../contract';
import { MODEL_CAPABILITY_PREFIX } from './dispatch';

/**
 * A worker's capability list, COLLAPSED for a log line.
 *
 * A worker offering the model zoo advertises ~137 capability tokens, 135 of them `stems:model:<token>`.
 * Printed verbatim that is a 6 KB line that buries the two or three tokens anyone reads a join message
 * for. So the per-model tokens are counted rather than listed, and the base capabilities print as before.
 */
export function summariseCapabilities(capabilities: string[]): string {
	const models = capabilities.filter((c) => c.startsWith(MODEL_CAPABILITY_PREFIX));
	const base = capabilities.filter((c) => !c.startsWith(MODEL_CAPABILITY_PREFIX));
	const tail = models.length > 0 ? `,+${models.length} models` : '';
	return `${base.join(',') || 'none'}${tail}`;
}

/** What a worker is told when core takes its job (#3845): a cancel is `job:cancel`, anything else `job:revoked`,
 *  with the reasons the reaper always sent. */
export function revokeFrame(held: Job, event: JobEvent): WorkerCommand {
	if (event === 'CANCEL') return { type: 'job:cancel', jobId: held.id, reason: 'cancelled' };
	const expired = held.status === 'assigned' ? 'ack-timeout' : 'progress-lease-expired';
	const why: Partial<Record<JobEvent, string>> = {
		RECOVER: 'core restarted',
		LEASE_EXPIRED: expired,
		YIELD: 'gave way to a pick'
	};
	const reason = why[event] ?? 'failed';
	return { type: 'job:revoked', jobId: held.id, reason };
}

/** The wire revision a hello names: 0 for a worker that predates the field, or sends no whole number. */
export const helloProtocol = (p: unknown): number => (typeof p === 'number' && Number.isInteger(p) && p >= 0 ? p : 0);

/** DL-BLD-35: the longest worker id core accepts, and the largest `worker:hello` frame. */
export const WORKER_ID_MAX = 64;
export const HELLO_MAX_BYTES = 16 * 1024;
/** #4664: a `job:failed` error and a `job:reject` reason (one line each from a real worker) are cut to these, not
 *  refused: a dropped `job:failed` would leave its job waiting out the lease. A stage is a name, so a longer one is
 *  refused. */
export const WORKER_ERROR_MAX = 2000;
export const WORKER_REASON_MAX = 500;
const STAGE_MAX = 64;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const optRef = (v: unknown) => v == null || typeof v === 'string';

/** #3804: the refs a completion applies must be strings, checked before the job is readied, so a bad frame is
 *  refused rather than half-applied. */
function artifactsOk(a: unknown): boolean {
	if (a == null) return true;
	if (!isObj(a)) return false;
	const { stems, lyrics, keys } = a;
	if (stems != null && !(isObj(stems) && [stems.instrumental, stems.vocals, stems.guideMix].every(optRef)))
		return false;
	// A `shift`'s keys: each entry is read again by `parseMadeKeys`, which drops any that names another song's files.
	if (keys != null && !(isObj(keys) && typeof keys.from === 'string' && Array.isArray(keys.made))) return false;
	if (keys != null && !(keys.made as unknown[]).every((k) => isObj(k) && optRef(k.instrumental) && optRef(k.guideMix)))
		return false;
	if (lyrics == null) return true;
	if (!isObj(lyrics) || !optRef(lyrics.uri)) return false;
	const c = lyrics.candidates;
	return c == null || (Array.isArray(c) && c.every((x) => isObj(x) && typeof x.ref === 'string'));
}

/** Why a worker frame is refused, or null. A frame it passes has its free-text fields cut to their bounds. */
export function validateWorkerMessage(msg: unknown): string | null {
	if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return 'malformed worker frame';
	const m = msg as Record<string, unknown>;
	if (typeof m.type !== 'string') return 'missing worker frame type';
	if (typeof m.workerId !== 'string' || m.workerId.length === 0) return 'missing workerId';
	if (m.workerId.length > WORKER_ID_MAX) return `workerId over ${WORKER_ID_MAX} chars`;
	// Every log line that names a worker prints its id, so a newline in one could forge a line.
	// eslint-disable-next-line no-control-regex
	if (/[\x00-\x1f\x7f]/.test(m.workerId)) return 'control character in workerId';
	if (m.lease !== undefined && typeof m.lease !== 'string') return 'malformed lease';
	switch (m.type) {
		case 'worker:hello':
			if (!Array.isArray(m.capabilities) || !m.capabilities.every((c) => typeof c === 'string'))
				return 'malformed capabilities';
			if (typeof m.concurrency !== 'number' || !Number.isFinite(m.concurrency)) return 'malformed concurrency';
			if (typeof m.version !== 'string') return 'malformed version';
			return null;
		case 'worker:warnings':
			return Array.isArray(m.warnings) ? null : 'malformed warnings';
		case 'worker:config-ack':
			return typeof m.configId === 'string' && typeof m.ok === 'boolean' ? null : 'malformed config-ack';
		case 'worker:catalogue':
			if (!Array.isArray(m.capabilities) || !m.capabilities.every((c) => typeof c === 'string'))
				return 'malformed capabilities';
			// Each offer must carry a usable token, because that token is what a job will name and what lands
			// in `job_attempts.model`. Everything else is display and may be absent.
			if (
				!Array.isArray(m.separators) ||
				!m.separators.every(
					(o) =>
						!!o &&
						typeof o === 'object' &&
						typeof (o as Record<string, unknown>).token === 'string' &&
						((o as Record<string, unknown>).token as string).length > 0
				)
			)
				return 'malformed separators';
			return null;
		case 'worker:heartbeat':
			if (typeof m.slotsFree !== 'number' || !Number.isFinite(m.slotsFree)) return 'malformed slotsFree';
			if (!Array.isArray(m.runningJobIds) || !m.runningJobIds.every((j) => typeof j === 'string'))
				return 'malformed runningJobIds';
			return null;
		case 'job:accept':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			return null;
		case 'job:reject':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.reason !== 'string') return 'malformed reason';
			m.reason = capText(m.reason, WORKER_REASON_MAX);
			return null;
		case 'job:progress':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.stage !== 'string' || m.stage.length > STAGE_MAX) return 'malformed stage';
			if (typeof m.pct !== 'number' || !Number.isFinite(m.pct)) return 'malformed pct';
			return null;
		case 'job:complete':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.mediaUri !== 'string') return 'malformed mediaUri';
			if (!artifactsOk(m.artifacts)) return 'malformed artifacts';
			return null;
		case 'job:failed':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.error !== 'string') return 'malformed error';
			if (typeof m.retryable !== 'boolean') return 'malformed retryable';
			m.error = capText(m.error, WORKER_ERROR_MAX);
			return null;
		case 'job:state':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.state !== 'string' || m.state.length === 0) return 'malformed state';
			if (typeof m.attempt !== 'number' || !Number.isFinite(m.attempt)) return 'malformed attempt';
			return null;
		case 'job:claim':
			if (!Array.isArray(m.jobIds) || !m.jobIds.every((j) => typeof j === 'string')) return 'malformed jobIds';
			if (
				m.leases !== undefined &&
				(!m.leases ||
					typeof m.leases !== 'object' ||
					Array.isArray(m.leases) ||
					!Object.values(m.leases).every((l) => typeof l === 'string'))
			)
				return 'malformed leases';
			return null;
		default:
			return 'unknown worker frame type';
	}
}
