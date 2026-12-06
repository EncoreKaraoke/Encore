// Screen budgets are off until the redesign's switch and the old code's deletion are done (owner, Dec 6; #3143). Each
// check still measures and reports; `ENCORE_BUDGETS=1` (in CI, the repository variable) holds it to its number again.
export const BUDGETS_ON = process.env.ENCORE_BUDGETS === '1';
