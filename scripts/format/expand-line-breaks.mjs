import ts from 'typescript';

const INDENT = '  ';
const MAX_PASSES = 10;
const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/;

function scriptKind(fileName) {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.tsx'))
    return ts.ScriptKind.TSX;
  if (lower.endsWith('.jsx'))
    return ts.ScriptKind.JSX;
  if (/\.(?:ts|mts|cts)$/.test(lower))
    return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function parse(fileName, text) {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, scriptKind(fileName));
}

function lineIndentAt(text, offset) {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const match = /^[ \t]*/.exec(text.slice(lineStart, offset));
  return match
    ? match[0]
    : '';
}

function applyFixes(text, fixes) {
  if (fixes.length === 0)
    return text;

  const unique = new Map();
  for (const fix of fixes) unique.set(`${String(fix.start)}:${String(fix.end)}`, fix);

  let result = text;
  for (const fix of [...unique.values()].sort((left, right) => right.start - left.start))
    result = result.slice(0, fix.start) + fix.text + result.slice(fix.end);
  return result;
}

function addBodyFix(sourceFile, text, ifNode, body, fixes) {
  const ifStart = ifNode.getStart(sourceFile);
  const bodyStart = body.getStart(sourceFile);
  const indent = `${lineIndentAt(text, ifStart)}${INDENT}`;
  const lineStart = text.lastIndexOf('\n', bodyStart - 1) + 1;
  const before = text.slice(lineStart, bodyStart);

  if (/^[ \t]*$/.test(before)) {
    if (before === indent)
      return;
    fixes.push({ start: lineStart, end: bodyStart, text: indent });
    return;
  }

  let whitespaceStart = bodyStart;
  while (
    whitespaceStart > 0
    && (text[whitespaceStart - 1] === ' ' || text[whitespaceStart - 1] === '\t')
  )
    whitespaceStart -= 1;
  fixes.push({ start: whitespaceStart, end: bodyStart, text: `\n${indent}` });
}

function collectIfFixes(fileName, text) {
  const sourceFile = parse(fileName, text);
  const fixes = [];
  const visit = (node) => {
    if (ts.isIfStatement(node)) {
      if (!ts.isBlock(node.thenStatement))
        addBodyFix(sourceFile, text, node, node.thenStatement, fixes);

      const alternate = node.elseStatement;
      const isBracelessElse = !!alternate && !ts.isBlock(alternate) && !ts.isIfStatement(alternate);
      if (isBracelessElse)
        addBodyFix(sourceFile, text, node, alternate, fixes);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return fixes;
}

function addTernaryFixes(sourceFile, text, node, fixes) {
  const testEnd = node.condition.end;
  const consequentStart = node.whenTrue.getStart(sourceFile);
  const consequentEnd = node.whenTrue.end;
  const alternateStart = node.whenFalse.getStart(sourceFile);
  const beforeQuestion = text.slice(testEnd, consequentStart);
  const beforeColon = text.slice(consequentEnd, alternateStart);

  const hasQuestionGap = /^\s*\?\s*$/.test(beforeQuestion);
  const hasColonGap = /^\s*:\s*$/.test(beforeColon);
  if (!hasQuestionGap || !hasColonGap)
    return;

  const questionIndex = testEnd + beforeQuestion.indexOf('?');
  const colonIndex = consequentEnd + beforeColon.indexOf(':');
  const indent = `${lineIndentAt(text, node.getStart(sourceFile))}${INDENT}`;
  const candidates = [
    { start: testEnd, end: questionIndex, text: `\n${indent}` },
    { start: questionIndex + 1, end: consequentStart, text: ' ' },
    { start: consequentEnd, end: colonIndex, text: `\n${indent}` },
    { start: colonIndex + 1, end: alternateStart, text: ' ' },
  ];

  for (const candidate of candidates)
    if (text.slice(candidate.start, candidate.end) !== candidate.text)
      fixes.push(candidate);
}

function collectTernaryFixes(fileName, text) {
  const sourceFile = parse(fileName, text);
  const fixes = [];
  const visit = (node) => {
    if (ts.isConditionalExpression(node))
      addTernaryFixes(sourceFile, text, node, fixes);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return fixes;
}

/**
 * Apply the project line-break rules that Oxfmt does not express: expand every
 * ternary expression and put every braceless if/else body on its own line.
 */
export function expandLineBreaks(fileName, source) {
  if (!SCRIPT_FILE.test(fileName))
    return source;

  let text = source;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const afterIf = applyFixes(text, collectIfFixes(fileName, text));
    const afterTernary = applyFixes(afterIf, collectTernaryFixes(fileName, afterIf));

    if (afterTernary === text)
      return text;

    text = afterTernary;
  }
  return text;
}
