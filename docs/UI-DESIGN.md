# UI design rules

The screens are built on the Encore design system: its `--enc-*` tokens, described in
[`core/design/tokens/README.md`](../core/design/tokens/README.md), and its components, described in
[`FRONTEND.md`](FRONTEND.md) (buttons are C8, status plates C12). This file holds the rules that still apply to
the shared `ui/` primitives. Each rule names the test that holds it. The principles these rules serve, in
priority order, are the [UI tenets](UI-TENETS.md). Contrast figures are WCAG 2.2 ratios computed from the token
values.

The screens are the phone's `(client)` and `(moment)` route groups, `/admin` and `/tv`
([`FRONTEND.md`](FRONTEND.md#the-new-ui-at-a-glance)). Their tokens come from one file, `core/design/tokens/tokens.json`:
`bun run tokens` builds `src/lib/design/tokens.css`, `theme.css` and `tokens.ts` from it, and
`design/tokens/check.mjs` checks the outputs; the old `app.css` tokens are gone (ENC-CLN-002). The tests named
here run in the unit suite, so in `bun run gates` and CI's `core-gate`; parity and the component gallery are CI's
`core-parity` and `core-component` ([`E2E.md`](E2E.md#gates)).

## 1. Contrast

Retired as an `app.css` rule with the old tokens (ENC-CLN-002): `--control-line`, `--line` and `--track-bg` are
gone. A control whose edge is its only cue draws it in `--enc-color-border-control` (`line.3`, #3596), which
holds SC 1.4.11's 3:1 on `surface-sunken`, `bg`, `surface-base` and `surface-raised` (3.31:1 on raised, the
lowest): `ui/input`, `ui/native-select`, `ui/slider`'s rail, `ui/switch`'s off track, the join and login name
fields, and shadcn's `--input`. `border-strong` (about 1.8:1 on raised) stays for edges that are not a control's
only boundary: cards, ghost buttons with a label, dividers. The design system's measured pairs (DS-17) hold the
text pairs, the focus rings, the ten singer slots (each a dot at 3:1 on the page and both surfaces, and ink on its
fill at 4.5:1) and the control edge, in every phase.

Held by `core/tests/unit/design/contrast.test.ts`.

## 2. The spacing ladder

Retired with the old `--space-*` ladder (ENC-CLN-002). Spacing is the design system's `--enc-space-*`
(`core/design/tokens/tokens.json`), held by `core/tests/unit/design/tokens.test.ts` (DS-16).

## 3. The type ladder

Retired with the old `--ph-text-*` ladder (ENC-CLN-002). Type sizes are the design system's
`--enc-font-size-*`, held by `core/tests/unit/design/tokens.test.ts` (DS-16).

## 4. One action, one look

An action is drawn one way everywhere: `ui/button` holds one set, the C8 one (`primary`, `secondary`, `quiet`,
`add`, `ok`, `danger`), and the types reject any other variant name. The old `SongRow` rules went with the old
library (#2177).

Held by `core/tests/unit/lib/enc-button.test.ts`.

## 5. One label register

Retired with the old field labels (ENC-CLN-002): `app.css`'s `.control-label` had no caller left, and no screen
draws a `<Field.Label>`; the new screens draw C13 rows and spell every label from the copy catalogue.

## 6. One commit control, and only when there is something to commit

Retired with the old settings scopes (ENC-YOU-090, #2177): the new screens save each setting as it changes
(C-SET-01), so there is no draft to commit.

## 7. The join gate sits in one place on both hosts

Retired with the old join (ENC-JOIN-090): the join is G-01 to G-04, one full-screen moment each at `/join` and
`/join/{code}`, so there are no longer two hosts to agree. CLAIM 7 and its gate spec went with it; the moments'
placement is held by their parity pairs and `quality()`.

## 8. Desktop width

Retired with the old `/` and `/library` (G-05's switch, #2177). The new screens' wide layouts come from the
design system's breakpoints (`--enc-*`, see [`core/design/tokens/README.md`](../core/design/tokens/README.md)).

## Not covered

Page layout, motion and the new screens' own components are the design system's, in [`FRONTEND.md`](FRONTEND.md);
motion review is in [`UI-CHECKLIST.md`](UI-CHECKLIST.md). Loading and error states have no rules here beyond what
[`UI-TENETS.md`](UI-TENETS.md) asks of them (no indicator that flashes, and a next action on every failure).
