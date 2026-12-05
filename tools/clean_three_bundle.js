// Remove insignificant whitespace embedded in Three.js GLSL shader strings so
// the generated vendor bundle also passes git diff --check.
const fs = require('node:fs');
const path = require('node:path');

const bundle = path.resolve(__dirname, '..', 'three.global.min.js');
const source = fs.readFileSync(bundle, 'utf8');
const cleaned = source
  .replace(/[ \t]+(?=\r?\n)/g, '')
  .replace(/^ +(?=\t)/gm, '');

if (cleaned !== source) fs.writeFileSync(bundle, cleaned);
