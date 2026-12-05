// Decision 3 (`failRule.admin`): the one sentence every admin surface says about a song that couldn't be made, A-06's
// Needs you item and A-24's banner alike (01 §8 `fail.admin`, or the no-singer variant when nobody was waiting).
import { t } from '$lib/copy/en-admin';
import { t as tp } from '$lib/copy';

export interface FailFacts {
	song: string;
	/** The job type (`fetch`, `stems`, `align`); a name not in the copy reads as itself. */
	job: string;
	worker: string;
	/** The classified reason (`out-of-memory`, `hung`, …); one not in the copy reads as itself. */
	reason: string;
	/** Who was waiting for it, when someone was. */
	singer?: string;
}

/** "{song} failed at {job} on {worker} ({reason}). {singer} kept their spot and is picking another." */
export function failSentence(f: FailFacts): string {
	const c = t.admin.home.needs.failed;
	const job = c.job[f.job] ?? f.job;
	const reason = c.reason[f.reason] ?? f.reason;
	return f.singer ? tp.fail.admin(f.song, job, f.worker, reason, f.singer) : c.noSinger(f.song, job, f.worker, reason);
}
