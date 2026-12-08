#!/usr/bin/env node
// Builds the three outputs of 02 §2.2 from design/tokens/tokens.json: tokens.css (--enc-* properties),
// theme.css (the Tailwind @theme bridge + shadcn alias map) and tokens.ts (JS values). No dependencies.
// Usage (from core/): bun run tokens
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const JSON_PATH = join(here, 'tokens.json');
export const CSS_PATH = join(here, '../../src/lib/design/tokens.css');
export const THEME_PATH = join(here, '../../src/lib/design/theme.css');
export const TS_PATH = join(here, '../../src/lib/design/tokens.ts');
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

// Output 2: the Tailwind v4 bridge, with Tailwind's defaults reset (DS-11), so every name ships as it is.
const THEME_MAP = [
  // [token path prefix, Tailwind namespace, name transform, filter]
  ['color.bg',            '--color-',   () => 'bg'],
  ['color.surface',       '--color-',   (p) => 'surface-' + p.slice(2).join('-')],
  ['color.border',        '--color-',   (p) => 'border-' + p.slice(2).join('-')],
  ['color.text',          '--color-',   (p) => 'text-' + p.slice(2).join('-')],
  ['color.accent',        '--color-',   (p) => 'accent-' + p.slice(2).join('-')],
  ['color.sign',          '--color-',   (p) => 'sign-' + p.slice(2).join('-')],
  ['color.status',        '--color-',   (p) => 'status-' + p.slice(2).join('-')],
  ['color.singer',        '--color-',   (p) => 'singer-' + p[2]],
  ['space',               '--spacing-', (p) => p[1]],
  ['size',                '--spacing-', (p) => p[1]],          // h-action, min-h-tap, w-rail, w-panel
  ['radius',              '--radius-',  (p) => p.slice(1).join('-')], // radius.tv.row -> tv-row
  ['font.size.phone',     '--text-',    (p) => 'phone-' + p[3]],
  ['font.size.tv960',     '--text-',    (p) => 'tv-' + p[3]],   // §2.5
  ['font.family',         '--font-',    (p) => p[2]],
  ['font.weight',         '--font-weight-', (p) => p[2]],
  ['font.line-height',    '--leading-', (p) => p[2]],
  ['font.tracking',       '--tracking-',(p) => p[2]],
  ['glow',                '--shadow-',  (p) => 'glow-' + p[1], (t) => t.type === 'shadow'],
  ['depth',               '--shadow-',  (p) => p[1]],
  ['motion.easing',       '--ease-',    (p) => p[2]],
  // No breakpoint.* theme names: app.css's @custom-variant tablet/wide/admin (§2.3) supply the variants, and the
  // --breakpoint-* reset removes sm:/md:/lg: so no raw rung is left.
];

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const declared = (css) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
/** Every custom property declared inside an @theme block of `css`. */
export function themeNames(css) {
  return declared([...stripComments(css).matchAll(/@theme[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join('\n'));
}

/** The namespaces whose Tailwind defaults the resets remove (DS-11): `bg-red-500` and `p-4` no longer generate. */
export const RESET_NAMESPACES = ['color', 'spacing', 'radius', 'text', 'font', 'shadow', 'ease', 'breakpoint'];

/** shadcn-svelte's theme names (DS-12), read from SHADCN_MAP's alias variables, as its own app.css writes them. */
export const SHADCN_THEME = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent',
  'accent-foreground', 'destructive', 'border', 'input', 'ring'];

/** [Tailwind theme name, token] pairs. Each name is unique, and none is a shadcn name. */
export function themeEntries(tokens) {
  const out = new Map(SHADCN_THEME.map((n) => [`--color-${n}`, null]));
  for (const [key, tok] of tokens) {
    for (const [prefix, ns, name, filter] of THEME_MAP) {
      if (!(key === prefix || key.startsWith(prefix + '.'))) continue;
      if (filter && !filter(tok)) continue;
      const theme = ns + name(tok.path);
      if (out.has(theme)) throw new Error(`theme name ${theme} (${key}) collides`);
      out.set(theme, tok);
      break;
    }
  }
  for (const n of SHADCN_THEME) out.delete(`--color-${n}`);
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

export function buildTheme(tokens) {
  const lines = [...themeEntries(tokens)].map(([name, tok]) => `  ${name}: var(${cssName(tok.path)});`);
  const resets = '  ' + RESET_NAMESPACES.map((ns) => `--${ns}-*: initial;`).join(' ');
  const shadcn = SHADCN_THEME.map((n) => `  --color-${n}: var(--${n});`);
  // Tailwind v4 has no --duration-* or border-width namespace: durations and border.* become @utility rules.
  const all = [...tokens.values()];
  const durations = all.filter((t) => t.path[0] === 'motion' && t.path[1] === 'duration')
    .map((t) => `@utility duration-${t.path[2]} { --tw-duration: var(${cssName(t.path)}); transition-duration: var(${cssName(t.path)}); animation-duration: var(${cssName(t.path)}); }`);
  const borders = all.filter((t) => t.path[0] === 'border' && t.path.at(-1) !== 'focus-offset')
    .map((t) => `@utility border-${t.path.slice(1).join('-')} { border-width: var(${cssName(t.path)}); border-style: solid; }`);
  // The resets come first (DS-11), so only the names below are in effect; then shadcn's names (DS-12), then ours.
  return [
    '/* GENERATED from design/tokens/tokens.json by build.mjs. Do not edit by hand. */',
    '@theme inline {',
    resets,
    ...shadcn,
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
