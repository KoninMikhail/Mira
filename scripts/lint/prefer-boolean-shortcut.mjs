#!/usr/bin/env node
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;
const DECLARATION_FILE = /\.d\.[cm]?ts$/;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'graphify-out', 'coverage']);

function toPosix(value) {
  return value.replaceAll('\\', '/');
}

function fileKey(fileName) {
  const resolved = path.resolve(fileName);
  if (process.platform === 'win32')
    return resolved.toLowerCase();
  return resolved;
}

function isUndefinedNode(node) {
  return ts.isIdentifier(node) && node.text === 'undefined';
}

function isUndefinedLike(type) {
  return (type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) !== 0;
}

function isTruthyNonUndefinedType(type, checker) {
  if (type.isUnion())
    return type.types.every((part) => isTruthyNonUndefinedType(part, checker));
  if (type.isIntersection())
    return type.types.every((part) => isTruthyNonUndefinedType(part, checker));

  const flags = type.flags;
  if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Null))
    return false;
  if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
    return false;
  if (flags & ts.TypeFlags.TypeParameter)
    return false;
  if (flags & ts.TypeFlags.BooleanLiteral)
    return checker.typeToString(type) === 'true';
  if (flags & ts.TypeFlags.StringLiteral)
    return type.value !== '';
  if (flags & ts.TypeFlags.NumberLiteral)
    return type.value !== 0 && !Number.isNaN(type.value);
  if (flags & ts.TypeFlags.BigIntLiteral)
    return type.value.base10Value !== '0';
  const falsyPrimitive =
    ts.TypeFlags.String | ts.TypeFlags.Number | ts.TypeFlags.Boolean | ts.TypeFlags.BigInt;
  if (flags & falsyPrimitive)
    return false;
  if (flags & ts.TypeFlags.EnumLike)
    return false;
  const truthyObject =
    ts.TypeFlags.Object
    | ts.TypeFlags.NonPrimitive
    | ts.TypeFlags.ESSymbol
    | ts.TypeFlags.UniqueESSymbol;
  return (flags & truthyObject) !== 0;
}

export function isBooleanShortcutEquivalentType(type, checker) {
  if (!type.isUnion())
    return isUndefinedLike(type) || isTruthyNonUndefinedType(type, checker);
  return type.types.every((part) => {
    if (isUndefinedLike(part))
      return true;
    return isTruthyNonUndefinedType(part, checker);
  });
}

function isTargetScript(name) {
  const isScript = SCRIPT_FILE.test(name);
  const isDeclaration = DECLARATION_FILE.test(name);
  return isScript && !isDeclaration;
}

function isSafeUnaryOperand(node) {
  return (
    ts.isIdentifier(node)
    || ts.isPropertyAccessExpression(node)
    || ts.isElementAccessExpression(node)
    || ts.isCallExpression(node)
    || ts.isNewExpression(node)
    || ts.isParenthesizedExpression(node)
    || ts.isNonNullExpression(node)
  );
}

function renderShortcut(operand, sourceFile, operatorKind, booleanContext) {
  const text = operand.getText(sourceFile);
  const wrapped = isSafeUnaryOperand(operand)
    ? text
    : `(${text})`;
  if (operatorKind === ts.SyntaxKind.EqualsEqualsEqualsToken)
    return `!${wrapped}`;
  if (booleanContext)
    return wrapped;
  return `!!${wrapped}`;
}

function hasCommentBetween(sourceFile, start, end) {
  const text = sourceFile.text.slice(start, end);
  return text.includes('//') || text.includes('/*');
}

function childBooleanContext(parent, child, inherited) {
  const isTransparentWrapper =
    ts.isParenthesizedExpression(parent)
    || ts.isAsExpression(parent)
    || ts.isSatisfiesExpression(parent)
    || ts.isNonNullExpression(parent);
  if (isTransparentWrapper)
    return inherited;
  if (ts.isIfStatement(parent))
    return child === parent.expression;
  const isConditionLoop = ts.isWhileStatement(parent) || ts.isDoStatement(parent);
  if (isConditionLoop)
    return child === parent.expression;
  if (ts.isForStatement(parent))
    return child === parent.condition;
  if (ts.isConditionalExpression(parent))
    return child === parent.condition;
  if (ts.isPrefixUnaryExpression(parent))
    return parent.operator === ts.SyntaxKind.ExclamationToken && child === parent.operand;
  if (ts.isCallExpression(parent) && parent.arguments[0] === child) {
    const callee = parent.expression;
    return ts.isIdentifier(callee) && callee.text === 'Boolean';
  }
  return false;
}

function findShortcutInNode(node, sourceFile, checker, booleanContext) {
  if (!ts.isBinaryExpression(node))
    return;

  const operatorKind = node.operatorToken.kind;
  const isEquality =
    operatorKind === ts.SyntaxKind.EqualsEqualsEqualsToken
    || operatorKind === ts.SyntaxKind.ExclamationEqualsEqualsToken;
  if (!isEquality)
    return;

  const leftUndefined = isUndefinedNode(node.left);
  const rightUndefined = isUndefinedNode(node.right);
  if (leftUndefined === rightUndefined)
    return;

  const operand = leftUndefined
    ? node.right
    : node.left;
  const type = checker.getTypeAtLocation(operand);
  if (!isBooleanShortcutEquivalentType(type, checker))
    return;

  const start = node.getStart(sourceFile);
  const end = node.end;
  const undefinedNode = leftUndefined
    ? node.left
    : node.right;
  const gapStart = leftUndefined
    ? undefinedNode.end
    : operand.end;
  const gapEnd = leftUndefined
    ? operand.getStart(sourceFile)
    : undefinedNode.getStart(sourceFile);
  const fixable = !hasCommentBetween(sourceFile, gapStart, gapEnd);
  const position = sourceFile.getLineAndCharacterOfPosition(start);

  return {
    file: sourceFile.fileName,
    start,
    end,
    line: position.line + 1,
    column: position.character + 1,
    text: sourceFile.text.slice(start, end),
    replacement: renderShortcut(operand, sourceFile, operatorKind, booleanContext),
    fixable,
  };
}

function isTargetSourceFile(sourceFile, targets) {
  if (sourceFile.isDeclarationFile)
    return false;
  return targets.has(fileKey(sourceFile.fileName));
}

export function collectShortcuts(program, fileNames) {
  const checker = program.getTypeChecker();
  const targets = new Map(fileNames.map((name) => [fileKey(name), path.resolve(name)]));
  const violations = [];

  for (const sourceFile of program.getSourceFiles()) {
    if (!isTargetSourceFile(sourceFile, targets))
      continue;

    const visit = (node, booleanContext) => {
      const violation = findShortcutInNode(node, sourceFile, checker, booleanContext);
      if (violation)
        violations.push(violation);
      ts.forEachChild(node, (child) => {
        visit(child, childBooleanContext(node, child, booleanContext));
      });
    };
    visit(sourceFile, false);
  }
  return violations;
}

export function applyShortcutFixes(text, violations) {
  let result = text;
  const fixable = violations.filter((violation) => violation.fixable);
  const ordered = fixable.sort((left, right) => right.start - left.start);
  for (const violation of ordered)
    result = result.slice(0, violation.start) + violation.replacement + result.slice(violation.end);
  return result;
}

async function collectTargetFiles(entries, root) {
  const files = [];
  const walk = async (absolute) => {
    const info = await stat(absolute);
    if (info.isFile()) {
      if (isTargetScript(absolute))
        files.push(absolute);
      return;
    }
    if (!info.isDirectory())
      return;

    for (const entry of await readdir(absolute, { withFileTypes: true })) {
      const child = path.join(absolute, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name))
          await walk(child);
        continue;
      }
      const isTargetFile = entry.isFile() && isTargetScript(entry.name);
      if (isTargetFile)
        files.push(child);
    }
  };

  for (const entry of entries) await walk(path.resolve(root, entry));
  return files.sort();
}

function createProgram(root, files) {
  const configPath = path.join(root, 'tsconfig.json');
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  if (configFile.error)
    throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n'));

  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
  const options = {
    ...parsed.options,
    noEmit: true,
    allowJs: true,
    checkJs: false,
    skipLibCheck: true,
  };
  return ts.createProgram(files, options);
}

async function applyFixes(violations) {
  const byFile = new Map();
  for (const violation of violations) {
    if (!violation.fixable)
      continue;
    const list = byFile.get(violation.file) ?? [];
    list.push(violation);
    byFile.set(violation.file, list);
  }
  for (const [file, list] of byFile) {
    const source = await readFile(file, 'utf8');
    await writeFile(file, applyShortcutFixes(source, list));
  }
}

async function main() {
  const root = process.cwd();
  const args = process.argv.slice(2);
  const fix = args.includes('--fix');
  const targets = args.filter((arg) => arg !== '--fix');
  const files = await collectTargetFiles(targets.length === 0
    ? ['.']
    : targets, root);
  const program = createProgram(root, files);
  const violations = collectShortcuts(program, files);

  if (fix)
    await applyFixes(violations);

  const remaining = fix
    ? violations.filter((violation) => !violation.fixable)
    : violations;
  for (const violation of remaining) {
    const relative = toPosix(path.relative(root, violation.file));
    console.error(
      `${relative}:${String(violation.line)}:${String(violation.column)} prefer-boolean-shortcut: use "${violation.replacement}" instead of "${violation.text}"`,
    );
  }
  if (remaining.length > 0)
    process.exitCode = 1;
  const replacedAll = fix && remaining.length === 0 && violations.length > 0;
  if (replacedAll)
    console.log(`Replaced ${String(violations.length)} undefined comparison(s).`);
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain)
  await main();
