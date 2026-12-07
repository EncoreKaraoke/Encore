#!/usr/bin/env node
// Builds the three outputs of 02 §2.2 from design/tokens/tokens.json: tokens.css (--enc-* properties),
// theme.css (the Tailwind @theme bridge + shadcn alias map) and tokens.ts (JS values). No dependencies.
// Usage (from core/): bun run tokens
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const JSON_PATH = join(here, 'tokens.json');
export const CSS_PATH = join(here, '../../src/lib/design/tokens.css');
export const THEME_PATH = join(here, '../../src/lib/design/theme.css');
export const TS_PATH = join(here, '../../src/lib/design/tokens.ts');
export const TAILWIND_THEME_PATH = createRequire(import.meta.url).resolve('tailwindcss/theme.css');
const PREFIX = '--enc-';
export const LOCAL_SCOPE = "[data-ui='enc'], [data-ui='enc'] *, [data-ui='enc']::before, [data-ui='enc']::after, [data-ui='enc'] ::before, [data-ui='enc'] ::after";
const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', '-apple-system', 'emoji', 'math']);

// Walk the DTCG tree. Groups pass their $type down; keys starting with $ are metadata.
export function collect(tree) {
  const tokens = new Map();
  (function walk(node, path, inheritedType) {
    const type = node.$type ?? inheritedType;
    if ('$value' in node) {
      tokens.set(path.join('.'), { path, type, value: node.$value, description: node.$description, ext: node.$extensions });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') || typeof child !== 'object' || child === null) continue;
      walk(child, [...path, key], type);
    }
  })(tree, [], undefined);
  return tokens;
}

export const cssName = (path) => PREFIX + path.join('-');
const ALIAS = /^\{([^}]+)\}$/;
const ref = (v, tokens) => {
  const m = typeof v === 'string' && v.match(ALIAS);
  if (!m) return null;
  if (!tokens.has(m[1])) throw new Error(`Unresolved alias {${m[1]}}`);
  return `var(${cssName(m[1].split('.'))})`;
};

export function toCss(tok, tokens) {
  const v = tok.value;
  const r = ref(v, tokens);
  if (r) return r;
  switch (tok.type) {
    case 'shadow': {
      const one = (s) => [s.offsetX, s.offsetY, s.blur, s.spread, ref(s.color, tokens) ?? s.color].join(' ');
      return Array.isArray(v) ? v.map(one).join(', ') : one(v);
    }
    case 'cubicBezier': return `cubic-bezier(${v.join(', ')})`;
    case 'fontFamily': return (Array.isArray(v) ? v : [v])
      .map((f) => (GENERIC_FONTS.has(f) ? f : `"${f}"`)).join(', ');
    default: return String(v);
  }
}

// Tokens that read a "local" token (one components override per element, like glow.color)
// are declared on every element so they pick up the local value instead of the root one.
function dependsOnLocal(key, tokens, seen = new Set()) {
  if (seen.has(key)) return false;
  seen.add(key);
  const tok = tokens.get(key);
  const refs = JSON.stringify(tok.value).match(/"\{[^{}"]+\}"/g) ?? [];
  return refs.some((r) => {
    const k = r.slice(2, -2);
    const t = tokens.get(k);
    return t?.ext?.['enc.local'] || dependsOnLocal(k, tokens, seen);
  });
}

export function build() {
  const tree = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
  const tokens = collect(tree);
  const root = [], local = [];
  let group = '';
  for (const [key, tok] of tokens) {
    const g = tok.path.slice(0, 2).join('.');
    const line = `  ${cssName(tok.path)}: ${toCss(tok, tokens)};${tok.description ? ` /* ${tok.description.replace(/\*\//g, '')} */` : ''}`;
    if (dependsOnLocal(key, tokens)) { local.push(line); continue; }
    if (g !== group) { root.push(`\n  /* ${g} */`); group = g; }
    root.push(line);
  }

  // Phases: the current phase's dials live in --enc-phase-<dial>; [data-phase] swaps them.
  const phases = tree.phase ?? {};
  const names = Object.keys(phases).filter((k) => !k.startsWith('$'));
  const def = phases.$extensions?.['enc.default'] ?? names[0];
  const selector = phases.$extensions?.['enc.selector'] ?? '[data-phase="{name}"]';
  const dials = (name) => Object.keys(phases[name]).filter((k) => !k.startsWith('$'));
  const map = (name) => dials(name).map((d) => `  ${PREFIX}phase-${d}: var(${PREFIX}phase-${name}-${d});`);

  const out = [
    '/* Encore design tokens: Neon Izakaya.',
    ' * GENERATED from tokens/tokens.json by tokens/build.mjs. Do not edit by hand. */',
    '',
    ':root {' + root.join('\n'),
    '',
    `  /* current phase (default: ${def}) */`,
    ...map(def),
    '}',
  ];
  // Scoped to new screens until phase 9 (DS-13), so old screens' elements carry none of these.
  if (local.length) out.push('', '/* Glows follow the nearest --enc-glow-color, so they are set on every element. */',
    `${LOCAL_SCOPE} {`, ...local, '}');
  for (const name of names) out.push('', `${selector.replace('{name}', name)} {`, ...map(name), '}');
  return out.join('\n') + '\n';
}

// Output 2: the Tailwind v4 bridge. Each name transform takes the infix ('' or 'enc-') so a name that collides
// with the old bridge or Tailwind's defaults moves to e.g. --spacing-enc-md / --text-tv-enc-body (DS-10).
const THEME_MAP = [
  // [token path prefix, Tailwind namespace, name transform, filter]
  ['color.bg',            '--color-',   (p, x) => x + 'bg'],
  ['color.surface',       '--color-',   (p, x) => 'surface-' + x + p.slice(2).join('-')],
  ['color.border',        '--color-',   (p, x) => 'border-' + x + p.slice(2).join('-')],
  ['color.text',          '--color-',   (p, x) => 'text-' + x + p.slice(2).join('-')],
  ['color.accent',        '--color-',   (p, x) => 'accent-' + x + p.slice(2).join('-')],
  ['color.sign',          '--color-',   (p, x) => 'sign-' + x + p.slice(2).join('-')],
  ['color.status',        '--color-',   (p, x) => 'status-' + x + p.slice(2).join('-')],
  ['color.singer',        '--color-',   (p, x) => 'singer-' + x + p[2]],
  ['space',               '--spacing-', (p, x) => x + p[1]],
  ['size',                '--spacing-', (p, x) => x + p[1]],          // h-action, min-h-tap, w-rail, w-panel
  ['radius',              '--radius-',  (p, x) => x + p.slice(1).join('-')], // radius.tv.row -> tv-row
  ['font.size.phone',     '--text-',    (p, x) => 'phone-' + x + p[3]],
  ['font.size.tv960',     '--text-',    (p, x) => 'tv-' + x + p[3]],   // §2.5
  ['font.family',         '--font-',    (p, x) => x + p[2]],
  ['font.weight',         '--font-weight-', (p, x) => x + p[2]],
  ['font.line-height',    '--leading-', (p, x) => x + p[2]],
  ['font.tracking',       '--tracking-',(p, x) => x + p[2]],
  ['glow',                '--shadow-',  (p, x) => 'glow-' + x + p[1], (t) => t.type === 'shadow'],
  ['depth',               '--shadow-',  (p, x) => x + p[1]],
  ['motion.easing',       '--ease-',    (p, x) => x + p[2]],
  // No breakpoint.* here until phase 9: app.css's @custom-variant tablet/wide/admin (§2.3) supplies the variants,
  // and a --breakpoint-* theme name would add rungs to Tailwind's `container` that old screens carry.
];

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const declared = (css) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
/** Every custom property declared inside an @theme block of `css`. */
export function themeNames(css) {
  return declared([...stripComments(css).matchAll(/@theme[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join('\n'));
}

/** The old app's names that gave output 2 its enc- infix. The old :root, its @theme bridge and src/tokens.css are
 *  deleted (ENC-CLN-002); these stay reserved only so the infixed names hold until the infix itself is dropped, in
 *  the next step of DL-BLD-01, which deletes this list. */
export const RETIRED_NAMES = [
  '--spacing-3xs', '--spacing-2xs', '--spacing-xs', '--spacing-sm', '--spacing-md', '--spacing-lg', '--spacing-2xl',
  '--spacing-4xl', '--spacing-tap', '--spacing-tv-safe-x', '--spacing-tv-safe-y', '--radius-pill',
  '--text-tv-lyric', '--text-tv-name', '--text-tv-body',
];

/** The names output 2 must not redefine (DS-10): Tailwind's defaults, and the retired names above. */
export function reservedNames() {
  return new Set([...themeNames(readFileSync(TAILWIND_THEME_PATH, 'utf8')), ...RETIRED_NAMES]);
}

/** [Tailwind theme name, token] pairs, with the enc- infix on collisions. */
export function themeEntries(tokens, reserved) {
  const out = new Map();
  for (const [key, tok] of tokens) {
    for (const [prefix, ns, name, filter] of THEME_MAP) {
      if (!(key === prefix || key.startsWith(prefix + '.'))) continue;
      if (filter && !filter(tok)) continue;
      let theme = ns + name(tok.path, '');
      if (reserved.has(theme)) theme = ns + name(tok.path, 'enc-');
      if (reserved.has(theme) || out.has(theme)) throw new Error(`theme name ${theme} (${key}) collides`);
      out.set(theme, tok);
      break;
    }
  }
  return out;
}

// shadcn-svelte's theme names, pointed at semantic tokens once, so stock components get the look.
// Scoped to new screens until phase 9 (DS-10, DS-13); phase 9 lifts the selector to :root.
const SHADCN_MAP = `[data-ui='enc'] {
  --background: var(--enc-color-bg);
  --foreground: var(--enc-color-text-primary);
  --card: var(--enc-color-surface-base);           --card-foreground: var(--enc-color-text-primary);
  --popover: var(--enc-color-surface-base);        --popover-foreground: var(--enc-color-text-primary);
  --primary: var(--enc-color-accent-primary);      --primary-foreground: var(--enc-color-text-on-neon);
  --secondary: var(--enc-color-surface-raised);    --secondary-foreground: var(--enc-color-text-primary);
  --muted: var(--enc-color-surface-sunken);        --muted-foreground: var(--enc-color-text-secondary);
  --accent: var(--enc-color-surface-pressed);      --accent-foreground: var(--enc-color-text-primary);
  --destructive: var(--enc-color-status-error-fg);
  --border: var(--enc-color-border-subtle);
  --input: var(--enc-color-border-control);
  --ring: var(--enc-color-accent-focus);
  --radius: var(--enc-radius-md);
}`;

export function buildTheme(tokens, reserved = reservedNames()) {
  const lines = [...themeEntries(tokens, reserved)].map(([name, tok]) => `  ${name}: var(${cssName(tok.path)});`);
  // Tailwind v4 has no --duration-* or border-width namespace: durations and border.* become @utility rules.
  const all = [...tokens.values()];
  const durations = all.filter((t) => t.path[0] === 'motion' && t.path[1] === 'duration')
    .map((t) => `@utility duration-${t.path[2]} { --tw-duration: var(${cssName(t.path)}); transition-duration: var(${cssName(t.path)}); animation-duration: var(${cssName(t.path)}); }`);
  const borders = all.filter((t) => t.path[0] === 'border' && t.path.at(-1) !== 'focus-offset')
    .map((t) => `@utility border-${t.path.slice(1).join('-')} { border-width: var(${cssName(t.path)}); border-style: solid; }`);
  // Phases 2–8 (DS-10, DS-11, DS-12): no `initial` resets and no shadcn --color-* names. Phase 9 (ENC-CLN-002) adds both.
  return [
    '/* GENERATED from design/tokens/tokens.json by build.mjs. Do not edit by hand. */',
    '@theme inline {',
    ...lines,
    '}',
    '',
    ...durations,
    ...borders,
    '',
    SHADCN_MAP,
  ].join('\n') + '\n';
}

// Output 3: the values JS needs, as numbers (breakpoints in px, durations in ms).
const toMs = (v) => {
  const m = String(v).match(/^([\d.]+)(ms|s)$/);
  if (!m) throw new Error(`not a duration: ${v}`);
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
};
const toPx = (v) => {
  const m = String(v).match(/^([\d.]+)(px|em|rem)$/);
  if (!m) throw new Error(`not a length: ${v}`);
  return Number(m[1]) * (m[2] === 'px' ? 1 : 16);
};

export function buildTs(tokens) {
  const group = (prefix, fn) => Object.fromEntries([...tokens].filter(([k]) => k.startsWith(prefix + '.'))
    .map(([k, t]) => [k.slice(prefix.length + 1), fn(t.value)]));
  const out = (name, value) => `export const ${name} = ${JSON.stringify(value, null, '\t')} as const;`;
  return [
    '// GENERATED from design/tokens/tokens.json by design/tokens/build.mjs. Do not edit by hand.',
    out('breakpoints', group('breakpoint', toPx)),
    out('durations', group('motion.duration', toMs)),
    out('coalesceMs', toMs(tokens.get('motion.coalesce').value)),
    out('cheer', group('motion.cheer', Number)),
    out('singerSlots', [...tokens.keys()].filter((k) => k.startsWith('color.singer.')).length),
  ].join('\n') + '\n';
}

/** [path, contents] for every generated file. */
export function outputs() {
  const tokens = collect(JSON.parse(readFileSync(JSON_PATH, 'utf8')));
  return [[CSS_PATH, build()], [THEME_PATH, buildTheme(tokens)], [TS_PATH, buildTs(tokens)]];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [path, text] of outputs()) {
    writeFileSync(path, text);
    console.log(`Wrote ${path}`);
  }
}
