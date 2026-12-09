// T-16 (§5): the retry line, from when PartyClient's next attempt is due (`party.retryAt`, AR-25). Pure.
import { t } from '$lib/copy/en-tv-screens';

/** `Trying again in {n} s` while an attempt waits, `n` rounded up; `Trying again now...` while one is in flight. */
export function retryLine(retryAt: number | null, now: number): string {
	if (retryAt === null || retryAt <= now) return t.tv.t16.retryNow;
	return t.tv.t16.retryIn(Math.ceil((retryAt - now) / 1000));
}
