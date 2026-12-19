import assert from 'node:assert/strict';
import { test } from 'node:test';

import { expandLineBreaks } from './expand-line-breaks.mjs';

const FILE = 'sample.ts';

void test('expandLineBreaks: expands ternary expressions and indents by context', () => {
  const input = `const short = ready ? 1 : 2;
const object = {
  value: ready ? 1 : 2,
};
foo(ready ? 1 : 2);
`;
  assert.equal(
    expandLineBreaks(FILE, input),
    `const short = ready
  ? 1
  : 2;
const object = {
  value: ready
    ? 1
    : 2,
};
foo(ready
  ? 1
  : 2);
`,
  );
});

void test('expandLineBreaks: keeps an already expanded ternary unchanged', () => {
  const input = `const value = ready
  ? 1
  : 2;
`;
  assert.equal(expandLineBreaks(FILE, input), input);
});

void test('expandLineBreaks: puts braceless if and else bodies on their own line', () => {
  const input = `if (ready) return;
if (a) {
  work();
} else fallback();
if (first) return 1;
else if (second) return 2;
else return 3;
`;
  assert.equal(
    expandLineBreaks(FILE, input),
    `if (ready)
  return;
if (a) {
  work();
} else
  fallback();
if (first)
  return 1;
else if (second)
  return 2;
else
  return 3;
`,
  );
});

void test('expandLineBreaks: converges for nested braceless ifs and ternary bodies', () => {
  const input = `if (outer) if (inner) return value ? a : b;
`;
  const expanded = expandLineBreaks(FILE, input);
  assert.equal(
    expanded,
    `if (outer)
  if (inner)
    return value
      ? a
      : b;
`,
  );
  assert.equal(expandLineBreaks(FILE, expanded), expanded);
});

void test('expandLineBreaks: ignores non-script files', () => {
  const input = '{"a": true}\n';
  assert.equal(expandLineBreaks('config.json', input), input);
});
