#!/usr/bin/env node
// Builds src/lib/design/tokens.css from design/tokens/tokens.json. No dependencies.
// Usage (from core/): bun run tokens
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const JSON_PATH = join(here, 'tokens.json');
export const CSS_PATH = join(here, '../../src/lib/design/tokens.css');
const PREFIX = '--enc-';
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
  if (local.length) out.push('', '/* Glows follow the nearest --enc-glow-color, so they are set on every element. */',
    '*, ::before, ::after {', ...local, '}');
  for (const name of names) out.push('', `${selector.replace('{name}', name)} {`, ...map(name), '}');
  return out.join('\n') + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(CSS_PATH, build());
  console.log(`Wrote ${CSS_PATH}`);
}
