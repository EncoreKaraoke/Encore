# Encore design tokens

A **token** is one named design decision: a colour, a size, a timing. Every screen uses these names instead of typing values by hand, so changing a token here changes it everywhere.

| File | What it is | Edit it? |
|---|---|---|
| `tokens.json` | **The source of truth.** Every token, its value and a one-line description. | Yes |
| `core/src/lib/design/tokens.css` | The same tokens as CSS variables (`--enc-...`), made from `tokens.json`. | No, it's rebuilt |
| `core/src/lib/design/theme.css` | The Tailwind `@theme` names (`bg-surface-base`, `p-enc-md`, ...) and the shadcn names, set only inside `[data-ui='enc']`. | No, it's rebuilt |
| `core/src/lib/design/tokens.ts` | The numbers code needs: breakpoints in px, durations in ms, cheer, singer slots. | No, it's rebuilt |
| `build.mjs` | Turns `tokens.json` into the three files above. | Rarely |
| `check.mjs` | Checks that everything still lines up. | Rarely |
| `SOURCE` | The EncoreUI-Assets tag and commit `tokens.json` was copied from. Encore has since added the TV, focus and shell tokens of the spec's 02 §2.5. | No |

## Living beside the old screens

Until phase 9 the new design system sits beside the old one. `src/app.css` imports `src/lib/design/{tokens,theme,base}.css` in one marked block; a new design file (fonts, glow) adds one `@import` line at the end of it. Everything those files style is scoped to a `[data-ui='enc']` root, so old screens render as before. Inside that root the focus ring is the 3px cyan ring at a 3px offset; the old 2px ring stops at its edge.

A new screen's root layout also calls `useEncUi()` (`src/lib/design/ui.ts`). Shared primitives read it to pick their Encore set: `ui/button` renders `primary`, `secondary`, `quiet`, `add`, `ok` and `danger` there, and its old variants everywhere else. Lint holds new-screen files to the Encore names (`config/eslint-surfaces.mjs`).

## Names that end in `enc-`

Until the old screens are gone, a Tailwind name the old app already uses (or Tailwind ships) gets an `enc-` in front of its last part, so both can live side by side: `p-enc-md`, `rounded-enc-pill`, `text-tv-enc-body`. Names nobody else uses ship plain: `p-base`, `rounded-tv-row`, `text-phone-page`. `build.mjs` works this out from `src/app.css`, `src/tokens.css` and Tailwind's own theme each time it runs.

## Change a value

1. Open `tokens.json` and find the token. Names read like a path: `color.neon.pink.glow` is under `color`, then `neon`, then `pink`.
2. Change its `"$value"`. Keep the same kind of value: a colour stays a hex like `"#ff3d8b"`, a size stays like `"18px"` or `"1rem"`, a time stays like `"320ms"`.
3. Rebuild and check, from `core/`:

   ```sh
   bun run tokens
   bun design/tokens/check.mjs
   ```

## Two kinds of token

- **Primitives** are raw values with plain names: `color.ink.2`, `color.neon.cyan.glow`. They say *what* a colour is.
- **Semantic** tokens say *what it's for*: `color.text.primary`, `color.accent.add`. Their value points at a primitive, written in braces: `"{color.paper.rice}"`.

Screens use **semantic** tokens. To recolour every "Add" button, change what `color.accent.add` points at, not the cyan primitive (other things use cyan too).

## Night phases

`phase.warmup`, `phase.peak` and `phase.late` hold the dials that change through the night (lead colour, glow strength, hum speed, room light). In CSS the current phase lives in `--enc-phase-accent`, `--enc-phase-hum` and friends. Put `data-phase="warmup"`, `"peak"` or `"late"` on the page (or any element) to switch; peak is the default.

## Glow colour

Glow shadows (`--enc-glow-sm`, `--enc-glow-lift` and the rest) take their colour from `--enc-glow-color`. Set it on the element that glows:

```css
.add { --enc-glow-color: var(--enc-color-accent-add); box-shadow: var(--enc-glow-lift); }
```

## What the check does

`bun design/tokens/check.mjs` fails if:

- a `{...}` reference points at a token that doesn't exist, or references loop;
- a semantic token has no description, or a semantic colour holds a raw hex instead of pointing at a primitive;
- `tokens.css`, `theme.css` or `tokens.ts` doesn't match what `build.mjs` would make (someone edited it by hand, or forgot to rebuild).

The format is the [W3C Design Tokens (DTCG)](https://www.designtokens.org/tr/drafts/format/) format, so design tools that read DTCG can import `tokens.json`.
