# Encore design tokens

A **token** is one named design decision: a colour, a size, a timing. Every screen uses these names instead of typing values by hand, so changing a token here changes it everywhere.

| File | What it is | Edit it? |
|---|---|---|
| `tokens.json` | **The source of truth.** Every token, its value and a one-line description. | Yes |
| `tokens.css` | The same tokens as CSS variables (`--enc-...`), made from `tokens.json`. | No, it's rebuilt |
| `build.mjs` | Turns `tokens.json` into `tokens.css`. | Rarely |
| `check.mjs` | Checks that everything still lines up. | Rarely |

You need [Node.js](https://nodejs.org) (version 18 or newer). Nothing else gets installed.

## Change a value

1. Open `tokens/tokens.json` and find the token. Names read like a path: `color.neon.pink.glow` is under `color`, then `neon`, then `pink`.
2. Change its `"$value"`. Keep the same kind of value: a colour stays a hex like `"#ff3d8b"`, a size stays like `"18px"` or `"1rem"`, a time stays like `"320ms"`.
3. Rebuild and check, from the repo root:

   ```sh
   node tokens/build.mjs
   node tokens/check.mjs
   ```

4. Open the style guide (`prototypes/style-guide/`) and look. It reads `tokens.css` directly, so it shows the change right away.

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

`node tokens/check.mjs` fails if:

- a `{...}` reference points at a token that doesn't exist, or references loop;
- a semantic token has no description, or a semantic colour holds a raw hex instead of pointing at a primitive;
- `tokens.css` doesn't match what `build.mjs` would make (someone edited it by hand, or forgot to rebuild);
- the style guide contains a raw colour (hex, `rgb()`, `oklch()`) or a px value other than `0` and `1px`.

The format is the [W3C Design Tokens (DTCG)](https://www.designtokens.org/tr/drafts/format/) format, so design tools that read DTCG can import `tokens.json`.
