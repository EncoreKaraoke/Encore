#!/usr/bin/env node
// Checks the token system. No dependencies. Usage (from core/): bun design/tokens/check.mjs
// 1. every alias in tokens.json resolves, with no cycles
// 2. every semantic token is an alias or a plain number/size, and has a description
// 3. tokens.css, theme.css and tokens.ts are byte-for-byte what build.mjs makes
// The design repo's style-guide scan is dropped here; DS-16 scans Encore's own sources instead.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { collect, outputs, JSON_PATH } from './build.mjs';

const tree = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
const tokens = collect(tree);
const primitivePrefixes = tree.$extensions['enc.tiers'].primitive;
const isPrimitive = (k) => primitivePrefixes.some((p) => k === p || k.startsWith(p + '.'));
const errors = [];
const aliasesIn = (v) => (JSON.stringify(v).match(/"\{[^{}"]+\}"/g) ?? []).map((r) => r.slice(2, -2));

function resolve(key, seen = []) {
  if (seen.includes(key)) throw new Error(`cycle: ${[...seen, key].join(' -> ')}`);
  const tok = tokens.get(key);
  if (!tok) throw new Error(`missing token {${key}}`);
  for (const a of aliasesIn(tok.value)) resolve(a, [...seen, key]);
}

let primitives = 0, semantic = 0;
for (const [key, tok] of tokens) {
  try { resolve(key); } catch (e) { errors.push(`${key}: ${e.message}`); }
  if (!tok.type) errors.push(`${key}: no $type`);
  if (isPrimitive(key)) {
    primitives++;
    if (aliasesIn(tok.value).length) errors.push(`${key}: a primitive must not alias another token`);
  } else {
    semantic++;
    if (!tok.description) errors.push(`${key}: semantic token without $description`);
    const literalColour = tok.type === 'color' && !aliasesIn(tok.value).length;
    if (literalColour) errors.push(`${key}: semantic colour must alias a primitive`);
    if (tok.type === 'shadow' && !aliasesIn(tok.value).length) errors.push(`${key}: shadow colour must alias a token`);
  }
}

for (const [path, text] of outputs())
  if (readFileSync(path, 'utf8') !== text) errors.push(`${basename(path)} is out of date: run \`bun run tokens\``);

console.log(`tokens: ${tokens.size} (primitive ${primitives}, semantic ${semantic})`);
if (errors.length) {
  console.error(errors.map((e) => '  FAIL ' + e).join('\n'));
  process.exit(1);
}
console.log('OK: aliases resolve, semantic tokens described, generated files match build');
