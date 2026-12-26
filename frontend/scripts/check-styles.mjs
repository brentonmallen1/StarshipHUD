// Two checks. First: fails when a stylesheet hardcodes a colour. Colours are defined once as
// tokens (styles/index.css, styles/themes.css); everything else uses var() /
// color-mix() so ship themes reach every widget.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// Second: fails when two stylesheets give one animation name different steps.
// Names are global, so the sheet that loads last would change the other's animation.
const SRC = new URL('../src', import.meta.url).pathname;
const TOKEN_FILES = new Set(['styles/index.css', 'styles/themes.css']);
const LITERAL = /#[0-9a-f]{3,8}\b|\brgba?\(\s*\d|\bhsla?\(\s*\d|:\s*[^;]*\b(white|black|gray|grey|red|green|blue|yellow|orange|cyan|magenta)\s*[;!]/i;

function* cssFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* cssFiles(path);
    else if (entry.name.endsWith('.css')) yield path;
  }
}

const KEYFRAMES = /@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)/g;

const problems = [];
const animations = new Map();
const clashes = [];
for (const file of cssFiles(SRC)) {
  const rel = relative(SRC, file);
  const css = readFileSync(file, 'utf8');
  for (const [, name, steps] of css.matchAll(KEYFRAMES)) {
    const known = animations.get(name) ?? { rel, steps: steps.replace(/\s+/g, '') };
    if (known.steps !== steps.replace(/\s+/g, '')) clashes.push(`${name}: src/${known.rel} and src/${rel}`);
    animations.set(name, known);
  }
  css.split('\n').forEach((line, i) => {
    const code = line.replace(/\/\*.*?\*\//g, '').trim();
    if (!code || code.startsWith('/*') || code.startsWith('*')) return;
    // Token files may define colours, but only in custom properties
    if (TOKEN_FILES.has(rel) && code.startsWith('--')) return;
    if (LITERAL.test(code)) problems.push(`src/${rel}:${i + 1}  ${code}`);
  });
}

if (problems.length) {
  console.error(`Hardcoded colours (use a token from styles/index.css instead):\n${problems.join('\n')}`);
  process.exit(1);
}
if (clashes.length) {
  console.error(`Animations with one name and different steps (rename one):\n${clashes.join('\n')}`);
  process.exit(1);
}
