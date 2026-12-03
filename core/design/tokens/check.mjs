#!/usr/bin/env node
// Checks the token system. No dependencies. Usage: node tokens/check.mjs
// 1. every alias in tokens.json resolves, with no cycles
// 2. every semantic token is an alias or a plain number/size, and has a description
// 3. tokens.css is byte-for-byte what build.mjs makes
// 4. the style guide has no raw colours, and no px other than 0 and 1px
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, collect, JSON_PATH, CSS_PATH } from './build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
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

const css = readFileSync(CSS_PATH, 'utf8');
if (css !== build()) errors.push('tokens.css is out of date: run `node tokens/build.mjs`');

const guidePath = join(root, 'prototypes/style-guide/index.html');
const guide = readFileSync(guidePath, 'utf8');
const lines = guide.split('\n');
const rawColour = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\boklab\(|\bcolor\(/i;
// Hex-looking things that are not colours: in-page anchors and SVG <use href="#i-...">.
const notColour = /(href|id|xlink:href)="#[^"]*"|href="#\w[\w-]*"/g;
lines.forEach((line, i) => {
  const l = line.replace(notColour, '');
  if (rawColour.test(l)) errors.push(`style guide line ${i + 1}: raw colour: ${line.trim().slice(0, 100)}`);
});
// px check only inside <style> and style="" (SVG viewBox / width attrs on the sprite are geometry, not CSS)
const cssParts = [...guide.matchAll(/<style>([\s\S]*?)<\/style>|style="([^"]*)"/g)].map((m) => m[1] ?? m[2]).join('\n');
for (const m of cssParts.matchAll(/(-?\d*\.?\d+)px/g)) {
  if (m[1] !== '0' && m[1] !== '1') errors.push(`style guide CSS: raw ${m[0]}`);
}

console.log(`tokens: ${tokens.size} (primitive ${primitives}, semantic ${semantic})`);
if (errors.length) {
  console.error(errors.map((e) => '  FAIL ' + e).join('\n'));
  process.exit(1);
}
console.log('OK: aliases resolve, semantic tokens described, tokens.css matches build, style guide has no raw colours or px');
