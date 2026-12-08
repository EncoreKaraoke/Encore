// #3785: the TV client's own fixture branches are compiled in by `__ENCORE_TV_FIXTURES__` (vite.config.ts): TvApp's
// `?state=T-07` hold and `?drift=`, and stageAudio's `encStageAudio` graph. `ENCORE_FIXTURES=1 ENCORE_TV_FIXTURES=0`
// builds the server's fixture door (D-32) without them, so the TV bundle is the one a TV loads. The `tv` and `tv-perf`
// projects run on that build on a release run with ENCORE_TV_FIXTURES=0 here too, and a check that needs a branch
// skips, naming it.
import { test } from '@playwright/test';

/** False when the run is on a build made with ENCORE_TV_FIXTURES=0. */
export const TV_BRANCHES = process.env.ENCORE_TV_FIXTURES !== '0';

export type TvBranch = '?state=T-07' | '?drift=' | 'encStageAudio';

/** The skip's named reason. */
export const tvBranchReason = (branch: TvBranch) =>
	`needs the TV client's ${branch} fixture branch, left out of an ENCORE_TV_FIXTURES=0 build (#3785)`;

/** Skips the running test on a build without the TV client's fixture branches, naming the one it needs. */
export function needsTvBranch(branch: TvBranch): void {
	test.skip(!TV_BRANCHES, tvBranchReason(branch));
}
