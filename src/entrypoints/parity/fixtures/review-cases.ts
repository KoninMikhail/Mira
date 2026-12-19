/** Golden review cases shared by the legacy pipeline and the worker handler. */
import type { ChangedFile, ReviewResult, Strictness } from '../../../contracts/worker/index.ts';

export interface ModelReply {
  status: number;
  body: string;
}

export interface ReviewCase {
  name: string;
  diff: string;
  changedFiles: ChangedFile[];
  strictness: Strictness;
  ignoredGlobs: string[];
  maxChunkTokens: number;
  modelReplies: Array<string | ModelReply>;
  expected: ReviewResult;
  expectedRequests: number;
}

const BIG_BUDGET = 60_000;

const DIFF_TWO_FILES = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  'diff --git a/src/b.ts b/src/b.ts',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1 +1 @@',
  '-x',
  '+y',
].join('\n');

const DIFF_ONE_FILE = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1 +1 @@',
  '-old',
  '+new',
].join('\n');

function file(path: string): ChangedFile {
  return { path, isBinary: false, isNew: false, isDeleted: false };
}

function reviewReply(
  findings: Array<{ severity: string; category: string; file_path: string; message: string }>,
): string {
  return JSON.stringify({ verdict: 'risks', summary: 'S', findings });
}

const SAME_FINDING = {
  severity: 'major',
  category: 'bug',
  file_path: 'src/a.ts',
  message: 'M',
};

const VALID = reviewReply([SAME_FINDING]);

export const REVIEW_CASES: ReviewCase[] = [
  {
    name: 'single-unit-dedup',
    diff: DIFF_TWO_FILES,
    changedFiles: [file('src/a.ts'), file('src/b.ts')],
    strictness: 'balanced',
    ignoredGlobs: ['**/*.lock'],
    maxChunkTokens: BIG_BUDGET,
    modelReplies: [
      reviewReply([
        SAME_FINDING,
        SAME_FINDING,
        { severity: 'minor', category: 'style', file_path: 'src/b.ts', message: 'nit' },
      ]),
    ],
    expected: {
      verdict: 'risks',
      summary: 'S',
      findings: [
        {
          severity: 'major',
          category: 'bug',
          filePath: 'src/a.ts',
          message: 'M',
        },
        {
          severity: 'minor',
          category: 'style',
          filePath: 'src/b.ts',
          message: 'nit',
        },
      ],
    },
    expectedRequests: 1,
  },
  {
    name: 'lenient-drops-minor',
    diff: DIFF_ONE_FILE,
    changedFiles: [file('src/a.ts')],
    strictness: 'lenient',
    ignoredGlobs: ['**/*.lock'],
    maxChunkTokens: BIG_BUDGET,
    modelReplies: [
      reviewReply([
        { severity: 'minor', category: 'style', file_path: 'src/a.ts', message: 'nit' },
        { severity: 'critical', category: 'bug', file_path: 'src/a.ts', message: 'boom' },
      ]),
    ],
    expected: {
      verdict: 'risks',
      summary: 'S',
      findings: [
        {
          severity: 'critical',
          category: 'bug',
          filePath: 'src/a.ts',
          message: 'boom',
        },
      ],
    },
    expectedRequests: 1,
  },
  {
    name: 'partial-failure',
    diff: DIFF_TWO_FILES,
    changedFiles: [file('src/a.ts'), file('src/b.ts')],
    strictness: 'balanced',
    ignoredGlobs: ['**/*.lock'],
    maxChunkTokens: 40,
    modelReplies: [VALID, { status: 500, body: 'unavailable' }],
    expected: {
      verdict: 'risks',
      summary: 'S',
      findings: [
        {
          severity: 'major',
          category: 'bug',
          filePath: 'src/a.ts',
          message: 'M',
        },
      ],
      degradations: ['Skipped review units: unit-1'],
    },
    expectedRequests: 2,
  },
  {
    name: 'bad-json-then-valid',
    diff: DIFF_ONE_FILE,
    changedFiles: [file('src/a.ts')],
    strictness: 'balanced',
    ignoredGlobs: ['**/*.lock'],
    maxChunkTokens: BIG_BUDGET,
    modelReplies: ['garbage', VALID],
    expected: {
      verdict: 'risks',
      summary: 'S',
      findings: [
        {
          severity: 'major',
          category: 'bug',
          filePath: 'src/a.ts',
          message: 'M',
        },
      ],
    },
    expectedRequests: 2,
  },
];
