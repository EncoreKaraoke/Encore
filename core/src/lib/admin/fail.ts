// Decision 3 (`failRule.admin`): what an admin surface says about a song that couldn't be made. One lean line from the
// song's newest failed attempt, the same on A-06, A-23 and A-24 (A-24 §5: the lean pass cut `fail.admin`'s sentence).
import { t } from '$lib/copy/en-admin';

export interface FailFacts {
	/** The job type (`fetch`, `stems`, `align`); a name not in the copy reads as itself. */
	job: string;
	worker: string;
	/** The classified reason (`out-of-memory`, `hung`, …); one not in the copy reads as itself. */
	reason: string;
	/** Who was waiting for it, when someone was. */
	singer?: string;
	/** The song they picked instead (A-06 §5), when they did. */
	swap?: string;
}

/** "{Job} on {worker}: {reason} · {singer} kept their spot[, picked {swap}]" (or "· nobody was waiting"). */
export function failLine(f: FailFacts): string {
	const c = t.admin.home.needs.failed;
	const job = t.admin.home.making.job[f.job as keyof typeof t.admin.home.making.job] ?? f.job;
	const at = c.at(job, f.worker, c.reason[f.reason] ?? f.reason);
	return f.singer ? c.kept(at, f.singer) + (f.swap ? c.swap(f.swap) : '') : c.nobody(at);
}
