# Encore design tokens

A **token** is one named design decision: a colour, a size, a timing. Every screen uses these names instead of typing values by hand, so changing a token here changes it everywhere.

| File | What it is | Edit it? |
|---|---|---|
| `tokens.json` | **The source of truth.** Every token, its value and a one-line description. | Yes |
| `core/src/lib/design/tokens.css` | The same tokens as CSS variables (`--enc-...`), made from `tokens.json`. | No, it's rebuilt |
| `core/src/lib/design/theme.css` | The Tailwind `@theme` names (`bg-surface-base`, `p-md`, ...), with Tailwind's own defaults reset, and the shadcn names, whose values are set on `:root`. | No, it's rebuilt |
| `core/src/lib/design/tokens.ts` | The numbers code needs: breakpoints in px, durations in ms, easings as CSS strings, cheer, singer slots. | No, it's rebuilt |
| `build.mjs` | Turns `tokens.json` into the three files above. | Rarely |
| `check.mjs` | Checks that everything still lines up. | Rarely |
| `SOURCE` | The EncoreUI-Assets tag and commit `tokens.json` was copied from. Encore has since added the TV, focus and shell tokens of the spec's 02 §2.5. | No |

## In the app

`src/app.css` imports `src/lib/design/{tokens,theme,base}.css` in one marked block; a new design file (fonts, glow) adds one `@import` line at the end of it. What those files style applies to every page, with no scoping attribute (ENC-CLN-004); the focus ring is the 3px cyan ring at a 3px offset.

`ui/button` has one set: `primary`, `secondary`, `quiet`, `add`, `ok` and `danger`. Lint holds new-screen files to those names and to C-BTN-02 (`config/eslint-surfaces.mjs`).

## Only these names

`theme.css` starts by resetting Tailwind's own colours, spacing, radii, type sizes, fonts, shadows, easings and breakpoints (`--color-*: initial` and the rest), so `bg-red-500`, `p-4` and `sm:` no longer exist. The only names left are the ones made from `tokens.json` (`p-md`, `gap-2xs`, `h-action`, `rounded-pill`, `text-tv-body`, `ease-out`) and shadcn's (`bg-primary`, `text-muted-foreground`). Use `tablet:`, `wide:` and `admin:` for breakpoints. A zero is written `p-[0]`, since there is no `--spacing` step to multiply.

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

## The cosmetic ratchet

DS-16 keeps raw colours and px at zero. `bun run cosmetic` counts the other raw cosmetic values in `src/`'s `.svelte` and `.css` files. It runs as a `check:fast` step, and as a unit test in CI. It leaves out `src/lib/design/` and the dev galleries, and counts:

- primitive colours used directly;
- radii and shadows;
- font sizes, families and weights;
- line-height and letter-spacing;
- opacity;
- durations and easings;
- gradients with raw stops;
- `color-mix()` glows.

It prints the counts per area (phone, TV, admin, components) and compares each file's counts with `cosmetic-baseline.json`:

- A count above the baseline fails. Use a token instead of the raw value.
- A count below it also fails until you run `bun run cosmetic --update` and commit the new baseline. That keeps the total going down. The target is 0 (#5851).

The counts come from regexes over the text, not a CSS parser, so they are approximate. `scripts/cosmetic-raw.mjs` lists each pattern and what it leaves out.

A value one token can hold becomes a token here, such as `opacity.disabled` or `font.line-height.hint`. Some values are built from several tokens: a striped or record pattern, or a computed line box. Those go in `src/lib/design/roles.css` as `--enc-pattern-*` and `--enc-line-box-*`. The TV's go in `roles-tv.css`, since roles.css's radial patterns may not reach the TV. A role that reads an element's own input (the Ring's `--enc-ring-color`, a bar's `--level`) is set on every element there, as the glows are. Keyframes the TV runs go in `keyframes.css`, which both surfaces load; the phone's own stay in `motion.css`. JavaScript that needs an easing (the Web Animations API takes no `var()`) reads `easings` from `tokens.ts`. Screens use only the role names.

The format is the [W3C Design Tokens (DTCG)](https://www.designtokens.org/tr/drafts/format/) format, so design tools that read DTCG can import `tokens.json`.
