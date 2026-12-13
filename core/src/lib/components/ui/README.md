# `src/lib/components/ui/` — the design-library copy-in target

shadcn-svelte components land **here**, as real files in `src/`. That is the whole reason
shadcn-svelte was chosen over a headless dependency: copy-in keeps component
CSS in the tree, where a reviewer, a unit test that reads source and Tailwind's single `@source` (§3) can all
reach it. A headless library moves that CSS into `node_modules`, where a 38 px button, a 14 px input, a `vh`
sheet cap and a `content: '✕'` are out of reach of all three.

**The shadcn migration filled this directory**, and the old UI's deletion (ENC-CLN-001) emptied most of it
again. Every component left is wired to a real call site in the Encore screens or the `/components/primitives`
dev story.

NO COUNT IS WRITTEN HERE ANY MORE, deliberately. This paragraph used to open "It holds 19 components" and
name all nineteen — and it was wrong within two changes, because a number in prose is a fact nothing
checks. `ls src/lib/components/ui/` is the count, and it is always right. What this file is FOR is the five
constraints below, which a directory listing cannot tell you.

The same rot hit the sentence that followed: "`Switch`, `Textarea` and `Separator` were vendored during the
migration and deleted again, because nothing used them." `Separator` is still gone. `Switch` and `Textarea`
came BACK and were wired, and `Textarea` went again with its one user, `LyricsReselect` (#2090), so the
sentence was describing a tree two changes old while sounding like a rule. The rule it was reaching for is
worth keeping, and it is the reason those two were deleted the first time: **"vendored but unwired" reads as
migrated when it is not**, so vendor a component in the change that USES it, never ahead of one.

`dialog`, `toggle-group` (with its dependency `toggle`) and `input-otp` were added for the redesign
(ENC-DS-008). They carry the design spec's five deviations in place (`tests/unit/lib/enc-primitives.test.ts`).

bits-ui is imported only in this directory (#5465, `tests/unit/lib/ui-kit-boundary.test.ts`). A surface that draws
its own dialog (the enc/ sheets, the banned-song popup) takes the unstyled parts from `primitives.ts`, and a surface
that is not a modal (C1b's side panel) closes on Esc with `escape.ts`, which leaves Esc to any dialog open over it.

Unused _parts_ of components we DO use are kept on purpose: a part is the registry's unit, and deleting
one makes the next `--overwrite` look like a regression. `InputOTP.Separator` and
`NativeSelect.OptGroup` are unrendered and staying (`alert-dialog` itself went whole, #4129). **The one exception is a part
whose own dependency goes**: when `Separator` was deleted, the `Field.Separator` and `Item.Separator` parts went
with it, because a part that imports a component we no longer vendor cannot compile.

The whole `drawer/` directory went for that same rule, and it is the largest instance of it. All thirteen
files — `drawer.svelte` through `drawer-overlay.svelte` and the barrel — imported `vaul-svelte`, so removing
that dependency left none of them able to compile. They were deleted together with it when the now-playing
sheet was replaced by a fixed-height strip plus a `/queue` tab, which is also why the DEPENDENCY could go:
the sheet was its only reason to exist. See `docs/FRONTEND.md` for that ruling, and note the registry
consequence: `shadcn-svelte add drawer` would re-add the dependency too, so re-vendoring the directory is a
decision about `vaul-svelte` and not just about files.

If you are adding the next one, the five sections below are the constraints that will bite you, in the
order they bit that migration.

---

## 1. Colour is the design system's, by its own names

The old `app.css` `:root` and its `@theme` bridge are gone (ENC-CLN-002). A component here spells the design
system's theme names from `lib/design/theme.css` — `bg-surface-raised`, `text-text-secondary`,
`border-border-strong`, `bg-accent-primary` — or its `--enc-*` tokens in scoped CSS. `theme.css` also emits
shadcn's `--color-primary` … `--color-ring` (DS-12, #3602), so a stock `bg-primary` from a fresh
`shadcn-svelte add` renders in the design system's colours; respell it by role when you touch it.

## 2. A scoped rule cannot reach an element a child component renders

This is the one that shipped a real bug, so it is first among the mechanics.

Svelte compiles `.foo { … }` to `.foo.svelte-<hash>` and puts that hash on elements **this file**
renders. Hand the class to a child component — `<SliderPrimitive.Root class="foo">` — and the element
that finally carries it belongs to Bits UI and carries no hash. The rule ships in the bundle and
matches nothing.

`slider.svelte` did exactly that. `min-height: var(--tap)` was dead in the build, the 28 px thumb
overflowed into the label above every settings slider, and **a source-reading check passed the whole
time** — it read the rule's TEXT, and the text was correct. A screenshot found it. This is why the live gate
measures RENDERED geometry (`tests/playwright/specs/gate/measured-hit-extents.spec.ts`) instead.

Two correct forms:

- `:global([data-slot='…'])` — shadcn's own attribute for the element, stable across a re-vendor in a
  way one of our class names is not. This is what `alert`, `slider` and `switch` use.
- put the class on a plain element **this** file renders. `input`, `native-select`, `skeleton` and
  `spinner` can do this because their root is a real tag.

Nothing checks this automatically any more: the broken form ships silently, so check reach by hand.

## 3. Tailwind scans only the folders `app.css` names

`app.css` uses `source(none)` plus one `@source` per folder's `.svelte` files (this one, `components/enc`,
`admin`, `client` and `routes`), because
whole-repo auto-detection
minted 50 utilities out of string literals in tests and markdown — two of which (`.underline`,
`.block`) collided with `ball` marker class names the app really applies, and the first painted a real
underline on the lyrics ball.

Two consequences, and the migration hit both:

- A utility written outside those folders, or in a `.ts` file, is emitted nowhere. Pages are scanned now
  (`routes`, #4120), but a call-site difference to one of these components is still a **variant** on it,
  for the next reason.
- A class handed to a component is scoped to the **caller**, where Svelte strips it as unused. So
  appearance moves into the component, and only page **layout** stays behind — on a wrapper element
  when it must apply to a grid or flex item.

## 4. Motion is banned by name, and transitions are transform/opacity only

`transition-*`, `animate-*`, `duration-*` and `ease-*` are banned as utility NAMES tree-wide, because a
keyframes utility cannot honour Reduce Motion. Nine of the migrated components shipped
`transition-all`; all of it was stripped.

Live motion is allowed when it is declared CSS on a composited property. `skeleton` and `spinner` both
declare their motion **inside** `@media (prefers-reduced-motion: no-preference)`, so motion is opt-in and
there is no reset that can lose the cascade.

## 5. Preflight is ON (ENC-CLN-004)

It was off while old screens existed: an earlier measurement put enabling it at **2,696 moved boxes** across 8
surfaces. With no old screen left, `app.css` imports `tailwindcss/preflight.css` into `@layer base`, so a shadcn
component gets the `box-sizing`, zeroed margins and padding and `list-style: none` it is written for. Still never
the one-line `@import 'tailwindcss'`: §3's `source(none)` depends on the parts.

## 6. The type scale here is the design system's

A font-size here is a `text-phone-*` utility (`lib/design/theme.css`) or `var(--enc-font-size-*)` in scoped
CSS, with a `leading-*` beside it, because nothing sets a line-height on `body`. The old `--ph-text-*` ladder and
its `leading-app-*` rungs are gone (ENC-CLN-002). Watch `cn()`: it is a stock `twMerge`, and a size utility it
does not recognise can land in the text-colour group, where a later colour class silently deletes it.

---

## Adding the next component

1. From `core/`, where `components.json` lives: `./node_modules/.bin/shadcn-svelte add <name> --yes` (`bunx`
   can fail against a private global registry). Run `bun test` from `core/` afterwards too; `bunfig.toml` and its
   preload live there, and running from this folder reports phantom failures.
2. Strip every motion utility (§4), and swap the registry's theme classes (`bg-popover`, `text-muted-foreground`)
   and any `var()` that isn't an `--enc-` token for the design system's: `cln-001.test.ts` fails on either.
3. Give it Encore's appearance where the registry's differs, and record **why** in a comment at the top
   of the file, naming the test that enforces each item where one does. Those comments are what make an
   `--overwrite` reviewable. They are free-form prose (`input/input.svelte` opens with one); `button/` keeps its
   list in a comment inside `<script module>`.
4. Watch §2 when you write the CSS.
5. If it replaces something a test pins, the test **follows what it watches** — re-point it in the same
   change, or retire it with its successor named (the retired-ids list at the top of
   `tests/playwright/world/selectors.ts` is the example of that form). A test whose premise a change ends
   must not be left passing vacuously.
6. Look at it. The four worst defects of the migration were all correct in source and wrong on screen, and every one
   was found by comparing before/after screenshots — the `shot` Playwright project is the capture
   script, and it runs against either tree.

## What is deliberately NOT here

- No shared `.card` class: `app.css`'s went with the old tokens (ENC-CLN-002), and every component that
  draws a card scopes its own `.card` rule on the design system's surfaces.
- The search dock's input stays native — a bare text node inside a composed container that wants none
  of what `Input` provides.
- `RangeBar` has no registry target at all.
