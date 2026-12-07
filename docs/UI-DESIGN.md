# UI design rules

The screens are built on the Encore design system: its `--enc-*` tokens, described in
[`core/design/tokens/README.md`](../core/design/tokens/README.md), and its components, described in
[`FRONTEND.md`](FRONTEND.md) (buttons are C8, status plates C12). This file holds the rules that still apply to
the shared `ui/` primitives and the `app.css` tokens they use: control contrast, the spacing and type ladders, and
one label register. Each rule names the test that holds it. The principles these rules serve, in priority order,
are the [UI tenets](UI-TENETS.md). Contrast figures are WCAG 2.2 ratios computed from the token values, and the
tests bound most of them.

The screens are the phone's `(client)` and `(moment)` route groups, `/admin` and `/tv`
([`FRONTEND.md`](FRONTEND.md#the-new-ui-at-a-glance)). Their tokens come from one file, `core/design/tokens/tokens.json`:
`bun run tokens` builds `src/lib/design/tokens.css`, `theme.css` and `tokens.ts` from it, and
`design/tokens/check.mjs` checks the outputs. The `app.css` tokens below belong to the old layer, which ENC-CLN-001
(#2177) deletes with the rules that need them. The tests named here run in the unit suite, so in `bun run gates` and
CI's `core-gate`; parity and the component gallery are CI's `core-parity` and `core-component`
([`E2E.md`](E2E.md#gates)).

## 1. A control's boundary clears 3:1 (SC 1.4.11)

Every text entry and every control whose edge is what says "this is a control" draws that edge with
`--control-line` (`#76769e`), not `--line`:

| pair                             | ratio      |
| -------------------------------- | ---------- |
| `--control-line` on `--card2`    | **3.65:1** |
| `--control-line` on `--card`     | **3.97:1** |
| `--control-line` on `--bg`       | **4.53:1** |
| `--control-line` on `--track-bg` | **3.13:1** |

The sites are `ui/input`, `ui/native-select` and `ui/slider`'s rail (a ring on
`.encore-slider-track`). `ui/button` is the C8 set and draws its edges with the `--enc-color-border-*` tokens.

**`--line` is NOT the control boundary, and must not be brightened into one.** `--line` (`#2a2a3e`) is the card
edge, the list-row rule, the table-head rule, the tab strip, the chip, the spinner and the skeleton shimmer; it
measures 1.13:1 on `--card2` and 1.23:1 on `--card`. Raising it to 3:1 would repaint all of those to fix a
handful of controls.

**`--track-bg` keeps its value** (1.27:1 on `--card`): it is a SURFACE (bars, progress hairlines, the artwork
placeholder), so the slider got a `--control-line` ring rather than a repainted rail. A rail FILL could not
serve anyway: on `--card`, 3:1 arrives between `#666666` (2.99:1) and `#6a6a6a` (3.18:1), a mid-grey bar.

**`--line-strong` bounds only INERT controls**, which 1.4.11 exempts: the slider thumb's `data-disabled:` arm.
It measures 1.57:1 on `--card`.

**The vendored checkbox is the one documented exception** (`--line` on `--card`, 1.23:1).

The focus ring is fine: `--focus` is 6.31:1 on `--bg` and 5.53:1 on `--card`.

Held by `core/tests/unit/lib/control-boundary-contrast.test.ts`.

## 2. The spacing ladder steps by at least 1.20

`--space-*` is nine rungs: **2 / 4 / 6 / 8 / 10 / 12 / 16 / 20 / 24** px (`3xs`, `2xs`, `xs`, `sm`, `md`, `lg`,
`2xl`, `4xl`, `5xl`). The rule is a **1.20 minimum adjacent RATIO**, not "no 2px step": 2px is a perceptible
1.5× at the bottom and was an invisible 1.11× at the top of the old ladder (18 → 20). Two pairs sit on the floor, `md` → `lg` (10 → 12) and
`4xl` → `5xl` (20 → 24).

- The names are addresses, not indices. `--space-xl` (14px) and `--space-3xl` (18px) are retired and the
  holes stay; renumbering would silently change what `var(--space-2xl)` means at every site spelling it.
- `--space-5xl` (24px) is the one INTER-surface rung, the section break. Against `.list-row`'s 8px
  `margin-bottom` it gives a 3.0 ratio between sections, where 16 gave 2.0.
- There is no 32 or 48. A declared rung that nothing spells is a defect in its own right, so **the next rung is
  minted WITH its first caller.**
- Most gaps are small on purpose: at least three quarters of rung-spelling `gap` / `row-gap` / `column-gap`
  declarations land wholly in 4–12px, because this is a 480px-max phone column of 8px-spaced rows.

The values are flat px deliberately: `/tv` composes them against a vh-rooted root font size.

Held by `core/tests/unit/lib/space-ladder.test.ts` (rung list and values, the 1.20 floor and its two named
pairs, both retirements, the `@theme` bridge being 1:1, no dead and no undeclared rung, the 4–12px gap floor).

## 3. The type ladder

`--ph-text-*` is four rungs, at a 16px root:

```
xs    md   base lg
0.75  0.9  1    1.1  rem
12    14.4 16   17.6 px
```

- **12px is the floor.** Nothing on the ladder goes under it; `--ph-text-2xs` is retired, with no declaration,
  no `@theme` alias and no caller.
- **No adjacent pair is closer than 1.09.** The closest is `base` → `lg`, 1.1; the two rungs under `base`
  sit inside 2.4px.
- `base` (16px, the form-control floor) is a fixed point.
- **The ladder ends at `lg`.** `--ph-text-3xl` (41.6px) is retired: it was a display size with one caller,
  `/stats`' hero number, which now takes the Spotlight's display rung (`--type-display`, 34px; #1436). Display
  sizes are the Spotlight's 34 and 56, never a rung on this reading ladder, and **a new rung is
  minted WITH its first caller**.
- `xl` (20px) is retired too: its last callers, the old phone header and the Queue sheet's title, went with the
  old dock.
- `sm` (13.12px) and `2xl` (24px) are retired too: their last callers, the old song page's lyrics parts, went
  when A-12's lyrics fix replaced them.

Held by `core/tests/unit/lib/type-ladder.test.ts`, which reds if a rung is added or dropped, if a retired rung
comes back, or if a rung loses its last caller — the point at which this section has to be revisited.

## 4. One action, one look

An action is drawn one way everywhere: `ui/button` holds one set, the C8 one (`primary`, `secondary`, `quiet`,
`add`, `ok`, `danger`), and the types reject any other variant name. The old `SongRow` rules went with the old
library (#2177).

Held by `core/tests/unit/lib/enc-button.test.ts`.

## 5. One label register

A field label is `--ph-text-md`, weight 500, sentence case, `--ink-dim`: `<Field.Label>` and `app.css`'s
`.control-label` resolve to the same declarations. No class dressed with `text-transform: uppercase` may sit on
or inside a field label; the letterspaced uppercase eyebrow is a section register, not a label register.

Wording: a label takes the second person exactly when the value is the singer's OWN (`Your name`,
`Your color`), and stays a bare noun for anything the room or the box owns. The string is also the accessible
name, which is why the rule is possessive rather than bare for both.

Held by `core/tests/unit/lib/label-register.test.ts`.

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
