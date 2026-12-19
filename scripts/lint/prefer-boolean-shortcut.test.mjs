import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import ts from 'typescript';

import { applyShortcutFixes, collectShortcuts } from './prefer-boolean-shortcut.mjs';

test('finds equivalent undefined comparisons and leaves falsy-capable types alone', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mira-boolean-shortcut-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'sample.ts');
  const source = `interface Box { value: string }
declare const box: Box | undefined;
declare const nullable: Box | null;
declare const text: string | undefined;
declare const flag: boolean | undefined;
declare const count: number | undefined;
declare const record: Record<string, unknown> | undefined;

export const checks = [
  box !== undefined,
  box === undefined,
  undefined !== box,
  record !== undefined,
  nullable !== undefined,
  text !== undefined,
  flag !== undefined,
  count !== undefined,
];

export function guarded() {
  if (box !== undefined) return 1;
  while (box === undefined) break;
  return 0;
}
`;
  await writeFile(file, source);
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    skipLibCheck: true,
  });
  const violations = collectShortcuts(program, [file]);
  assert.deepEqual(
    violations.map(({ text, replacement }) => `${text} -> ${replacement}`),
    [
      'box !== undefined -> !!box',
      'box === undefined -> !box',
      'undefined !== box -> !!box',
      'record !== undefined -> !!record',
      'box !== undefined -> box',
      'box === undefined -> !box',
    ],
  );
  assert.equal(
    applyShortcutFixes(source, violations),
    `interface Box { value: string }
declare const box: Box | undefined;
declare const nullable: Box | null;
declare const text: string | undefined;
declare const flag: boolean | undefined;
declare const count: number | undefined;
declare const record: Record<string, unknown> | undefined;

export const checks = [
  !!box,
  !box,
  !!box,
  !!record,
  nullable !== undefined,
  text !== undefined,
  flag !== undefined,
  count !== undefined,
];

export function guarded() {
  if (box) return 1;
  while (!box) break;
  return 0;
}
`,
  );
});

test('wraps compound operands in parentheses and skips commented gaps', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mira-boolean-shortcut-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'sample.ts');
  await writeFile(
    file,
    `interface Box { value: string }
declare function make(): Box | undefined;
declare const flag: boolean;
export const compound = make()! /* reason */ !== undefined;
export const nested = (flag ? make() : make()) !== undefined;
`,
  );
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    skipLibCheck: true,
  });
  const violations = collectShortcuts(program, [file]);
  assert.deepEqual(
    violations.map(({ text, replacement, fixable }) => ({ text, replacement, fixable })),
    [
      {
        text: 'make()! /* reason */ !== undefined',
        replacement: '!!make()!',
        fixable: false,
      },
      {
        text: '(flag ? make() : make()) !== undefined',
        replacement: '!!(flag ? make() : make())',
        fixable: true,
      },
    ],
  );
});
