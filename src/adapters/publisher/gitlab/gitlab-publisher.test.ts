import assert from 'node:assert/strict';
import { test } from 'node:test';

/** Unit tests for the idempotent GitLabPublisher. Uses in-memory fakes — no network. */
import type { Finding, ReviewResult } from '../../../contracts/worker/index.ts';
import { FINDING_MARKER_RE, SUMMARY_MARKER, findingMarker } from '../../../core/chatops/index.ts';
import { readiness } from '../../../core/ci/index.ts';
import type { JobKey } from '../../../core/domain/index.ts';
import { findingFingerprint } from '../../../core/idempotency/index.ts';
import { FakeIgnoreStore, FakeVcsWriter } from '../../../core/ports/fakes/index.ts';
import { presenceAckResult } from '../../../core/presence/index.ts';
import { unavailableReviewResult } from '../../../core/unavailable-review.ts';
import { fingerprintFromDiscussion } from './fingerprint-from-discussion.ts';
import { GitLabPublisher } from './gitlab-publisher.ts';

const job: JobKey = { projectId: 'group/app', mrIid: 42, headSha: 'abc123def456' };

function finding(
  over: Partial<Finding> & Pick<Finding, 'severity' | 'category' | 'filePath' | 'message'>,
): Finding {
  const f: Finding = {
    severity: over.severity,
    category: over.category,
    filePath: over.filePath,
    message: over.message,
  };

  if (over.lineStart !== undefined)
    f.lineStart = over.lineStart;

  if (over.rationale !== undefined)
    f.rationale = over.rationale;

  if (over.suggestion !== undefined)
    f.suggestion = over.suggestion;

  return f;
}

function sampleResult(over: Partial<ReviewResult> = {}): ReviewResult {
  return {
    verdict: over.verdict ?? 'risks',
    summary: over.summary ?? 'two issues found',
    findings: over.findings ?? [
      finding({
        severity: 'major',
        category: 'bug',
        filePath: 'src/a.ts',
        message: 'null deref',
        lineStart: 10,
      }),
      finding({
        severity: 'minor',
        category: 'style',
        filePath: 'src/b.ts',
        message: 'spacing',
        lineStart: 3,
      }),
    ],
    ...(over.degradations
      ? { degradations: over.degradations }
      : {}),
  };
}

void test('pilot observations contain only live visible findings, not progress or unavailable summaries', async () => {
  const writer = new FakeVcsWriter();
  const ignoreStore = new FakeIgnoreStore();
  const seen: string[][] = [];
  const publisher = new GitLabPublisher({
    writer,
    ignoreStore,
    onPublished: async (_job, _publication, keys) => {
      seen.push(keys);
    },
  });
  const publication = { id: 'review-1', automatic: true };
  const result = sampleResult();
  const [first, second] = result.findings;
  assert.ok(first && second);
  await ignoreStore.ignore(job.projectId, job.mrIid, findingFingerprint(first));
  await publisher.publish({ job, publication, result: presenceAckResult('starting', 'green') });
  await publisher.publish({ job, publication, result: unavailableReviewResult('unavailable') });
  await publisher.publish({ job, publication, result });
  assert.deepEqual(seen, [[findingFingerprint(second)]]);
});

void test('conflict cleanup deletes only standalone bot waits for the original SHA', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer, botUsername: 'mira' });
  const notes = () => writer.listNotes(job.projectId, job.mrIid);
  await publisher.waitForConflict(job);
  const notice = (await notes())[0];
  assert.ok(notice);
  notice.author = 'mira';
  assert.match(notice.body, /@mira review/);
  await publisher.waitForConflict(job);
  assert.equal((await notes()).length, 1);
  const wait = `${SUMMARY_MARKER}\n<!-- mira:ack:${job.headSha}:wait -->\n\nwaiting`;
  const bodies = [
    notice.body,
    wait,
    notice.body,
    wait,
    notice.body,
    notice.body,
    `${SUMMARY_MARKER}\n\ncompleted`,
    wait.replace('wait', 'green'),
    wait.replace(job.headSha, 'another'),
  ];
  for (const [index, body] of bodies.entries()) {
    const id = index + 1;
    const note = { id, body, author: id === 3
      ? 'alice'
      : 'mira', system: id === 5 };
    if (id !== notice.id)
      writer.seedNote(job.projectId, job.mrIid, note);
    const reply = { id: 10, body: 'please keep the thread', author: 'alice', system: false };
    writer.seedDiscussion(job.projectId, job.mrIid, {
      id: String(id),
      notes: id === 4
        ? [note, reply]
        : [note],
      resolved: false,
      individualNote: id !== 6,
    });
  }
  await new GitLabPublisher({ writer }).clearConflict(job);
  assert.equal((await notes()).length, 9);
  await publisher.clearConflict(job);
  await publisher.clearConflict(job);
  assert.deepEqual(
    (await notes()).map((note) => note.id),
    [3, 4, 5, 6, 7, 8, 9],
  );
  await publisher.publish({
    job,
    result: presenceAckResult('starting', 'green'),
    afterConflict: true,
  });
  assert.equal((await notes()).find((note) => note.id === 4)?.body, wait);
  assert.equal(
    (await notes()).find((note) => note.id === 7)?.body,
    `${SUMMARY_MARKER}\n\ncompleted`,
  );
});

void test('CI progress edits the same wait, preserves copy and never resolves findings', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  await publisher.publish({ job, result: sampleResult() });
  const testJob = {
    id: 1,
    name: 'test',
    status: 'running',
    when: 'on_success',
    allowFailure: false,
  };
  const snapshot = { description: '', jobs: [testJob, { ...testJob, id: 2 }] };
  await publisher.publish({
    job,
    result: presenceAckResult('Жду CI', 'wait'),
    readiness: readiness(snapshot),
  });
  testJob.status = 'success';
  await publisher.publish({
    job,
    result: presenceAckResult('другая фраза', 'wait'),
    readiness: readiness(snapshot),
  });
  const notes = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notes.length, 1);
  assert.match(notes[0]?.body ?? '', /Жду CI[\s\S]+1 из 2/);
  assert.doesNotMatch(notes[0]?.body ?? '', /Хочешь обсудить ревью/);
  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.ok(discussions.every((item) => !item.resolved));
});

void test('readiness changes affect only status and bot approval; one reminder per review', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer, localeFor: () => 'en' });
  const clean = { description: '', jobs: [], mergeStatus: 'mergeable', pipelineStatus: 'success' };
  const conflict = readiness({ ...clean, hasConflicts: true });
  const result = sampleResult({ verdict: 'ok', findings: [], summary: 'My code review' });
  const reviewed = {
    ...job,
    verdict: result.verdict,
    reviewedAt: '2026-12-24T00:00:00Z',
    timedOut: false,
  };
  await publisher.publish({ job, result, readiness: conflict });
  const notes = () => writer.listNotes(job.projectId, job.mrIid);
  const body = async () => (await notes())[0]?.body ?? '';
  assert.match(await body(), /Resolve conflicts/);
  assert.doesNotMatch(await body(), /ok to merge/);
  await publisher.refresh({ ...reviewed, last: conflict }, readiness(clean));
  assert.match(await body(), /My code review[\s\S]+GitLab allows merging/);
  assert.doesNotMatch(await body(), /Resolve conflicts/);
  await publisher.refresh(
    { ...reviewed, last: readiness(clean) },
    readiness({ ...clean, pipelineStatus: 'failed' }),
  );
  assert.deepEqual(
    writer.approvals.map((call) => call.action),
    ['unapprove', 'approve', 'unapprove'],
  );
  const previous = { ...reviewed, last: readiness(clean) };
  await publisher.outdated(previous, true);
  await publisher.outdated(previous, true);
  assert.equal((await notes()).length, 2);
  assert.match((await notes())[1]?.body ?? '', /@mira review/);
  assert.match(await body(), /earlier commit/);
  assert.equal(writer.approvals.at(-1)?.action, 'unapprove');
  await publisher.publish({
    job: { ...job, headSha: 'next' },
    result,
    readiness: readiness(clean),
    freshSummary: true,
  });
  await publisher.outdated(previous, true);
  assert.equal(writer.approvals.at(-1)?.action, 'approve');
  assert.equal((await notes()).length, 3);
});

void test('GitLabPublisher: summary and findings read like Mira, not a ticket dump', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const result = sampleResult({
    findings: [
      finding({
        severity: 'major',
        category: 'bug',
        filePath: 'src/a.ts',
        message: 'тут user может прийти пустым',
        lineStart: 10,
        rationale: 'упадём на .id',
        suggestion: 'верни earlier, если user нет',
      }),
    ],
  });

  await publisher.publish({ job, result });

  const summary = (await writer.listNotes(job.projectId, job.mrIid))[0]?.body ?? '';
  assert.ok(summary.includes('**Вердикт: есть риски**'));
  assert.ok(summary.includes('Нашла: **1 важное**'));
  assert.ok(summary.includes('`@mira проверь моё исправление`'));
  assert.ok(summary.includes('Без `@mira` я в разговор не вмешиваюсь'));
  assert.equal(summary.includes('critical'), false);
  assert.equal(summary.includes('[major · bug]'), false);

  const discussion = (await writer.listDiscussions(job.projectId, job.mrIid))[0];
  const body = discussion?.notes[0]?.body ?? '';
  assert.ok(body.includes('**Важно** · баг · `src/a.ts:10`'));
  assert.ok(body.includes('*Почему:* упадём на .id'));
  assert.ok(body.includes('*Как поправить:* верни earlier, если user нет'));
  assert.ok(body.includes('`@mira как это исправить?`'));
});

void test('each finding invites a reply, with a neutral prompt for critical risks', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer, localeFor: () => 'en' });
  const findings = (['critical', 'major', 'minor'] as const).map((severity) =>
    finding({ severity, category: 'bug', filePath: `${severity}.ts`, message: 'Unexpected null' }),
  );
  await publisher.publish({ job, result: sampleResult({ findings }) });
  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(discussions.length, 3);
  for (const discussion of discussions) assert.match(discussion.notes[0]?.body ?? '', /`@mira/);
  const critical = discussions[0]?.notes[0]?.body ?? '';
  assert.match(critical, /`@mira how can I reproduce this\?`/);
  assert.doesNotMatch(critical, /💬/);
});

void test('GitLabPublisher: first publish creates summary note and finding discussions', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const result = sampleResult();

  await publisher.publish({ job, result });

  const notes = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notes.length, 1);
  assert.ok(notes[0]?.body.includes(SUMMARY_MARKER));
  assert.ok(notes[0]?.body.includes('есть риски'));
  assert.ok(notes[0]?.body.includes('two issues found'));

  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(discussions.length, 2);

  for (const f of result.findings) {
    const fp = findingFingerprint(f);
    const discussion = discussions.find((d) => fingerprintFromDiscussion(d) === fp);
    assert.ok(discussion, `discussion for ${fp}`);
    assert.ok(discussion.notes[0]?.body.includes(findingMarker(fp)));
    assert.equal(discussion.resolved, false);
  }
});

void test('GitLabPublisher: re-publish updates summary and does not duplicate discussions', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const result = sampleResult();

  await publisher.publish({ job, result });
  const notesAfterFirst = await writer.listNotes(job.projectId, job.mrIid);
  const summaryId = notesAfterFirst[0]?.id;
  const discussionsAfterFirst = await writer.listDiscussions(job.projectId, job.mrIid);

  const updated = sampleResult({ summary: 'updated summary text' });
  await publisher.publish({ job, result: updated });

  const notesAfterSecond = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notesAfterSecond.length, 1);
  assert.equal(notesAfterSecond[0]?.id, summaryId);
  assert.ok(notesAfterSecond[0]?.body.includes('updated summary text'));

  const discussionsAfterSecond = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(discussionsAfterSecond.length, discussionsAfterFirst.length);
  for (const d of discussionsAfterFirst)
    assert.ok(
      discussionsAfterSecond.some((x) => x.id === d.id),
      `discussion ${d.id} preserved`,
    );
});

void test('GitLabPublisher: removed finding resolves its discussion', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const first = sampleResult();

  await publisher.publish({ job, result: first });
  const removedFp = findingFingerprint(first.findings[0]!);
  const discussionsAfterFirst = await writer.listDiscussions(job.projectId, job.mrIid);
  const removedDiscussion = discussionsAfterFirst.find(
    (d) => fingerprintFromDiscussion(d) === removedFp,
  );
  assert.ok(removedDiscussion);

  const second = sampleResult({ findings: [first.findings[1]!] });
  await publisher.publish({ job, result: second });

  const discussionsAfterSecond = await writer.listDiscussions(job.projectId, job.mrIid);
  const resolved = discussionsAfterSecond.find((d) => d.id === removedDiscussion.id);
  assert.equal(resolved?.resolved, true);
});

void test('GitLabPublisher: muted finding is skipped and prior discussion is resolved', async () => {
  const writer = new FakeVcsWriter();
  const ignoreStore = new FakeIgnoreStore();
  const publisher = new GitLabPublisher({ writer, ignoreStore });
  const result = sampleResult();
  const mutedFinding = result.findings[0]!;
  const mutedFp = findingFingerprint(mutedFinding);

  await publisher.publish({ job, result });
  const beforeMute = await writer.listDiscussions(job.projectId, job.mrIid);
  const mutedDiscussion = beforeMute.find((d) => fingerprintFromDiscussion(d) === mutedFp);
  assert.ok(mutedDiscussion);

  await ignoreStore.ignore(job.projectId, job.mrIid, mutedFp);
  await publisher.publish({ job, result });

  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(
    discussions.filter((d) => fingerprintFromDiscussion(d) === mutedFp).length,
    1,
    'no duplicate for muted fingerprint',
  );
  const after = discussions.find((d) => d.id === mutedDiscussion.id);
  assert.equal(after?.resolved, true);

  const activeFp = findingFingerprint(result.findings[1]!);
  const active = discussions.find((d) => fingerprintFromDiscussion(d) === activeFp);
  assert.equal(active?.resolved, false);
});

void test('GitLabPublisher: inline position when resolvePosition returns one', async () => {
  const writer = new FakeVcsWriter();
  const position = {
    baseSha: 'base',
    startSha: 'start',
    headSha: job.headSha,
    newPath: 'src/a.ts',
    newLine: 10,
  };
  const publisher = new GitLabPublisher({
    writer,
    resolvePosition: (_j, finding) => (finding.filePath === 'src/a.ts'
      ? position
      : undefined),
  });
  const result = sampleResult({ findings: [resultFinding()] });

  await publisher.publish({ job, result });

  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(discussions.length, 1);
  assert.deepEqual(writer.positions.get(discussions[0]!.id), position);
});

void test('GitLabPublisher: general discussion without inline position', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const result = sampleResult({ findings: [resultFinding()] });

  await publisher.publish({ job, result });

  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(discussions.length, 1);
  assert.equal(writer.positions.has(discussions[0]!.id), false);
  assert.ok(discussions[0]?.notes[0]?.body.includes('`src/a.ts:10`'));
});

void test('GitLabPublisher: creates discussions in deterministic order', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const findings = [
    finding({ severity: 'minor', category: 'style', filePath: 'z.ts', message: 'z', lineStart: 1 }),
    finding({
      severity: 'critical',
      category: 'security',
      filePath: 'a.ts',
      message: 'sqli',
      lineStart: 5,
    }),
    finding({ severity: 'major', category: 'bug', filePath: 'm.ts', message: 'bug', lineStart: 2 }),
  ];
  const result = sampleResult({ findings });

  await publisher.publish({ job, result });

  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  const fps = discussions.map((d) => fingerprintFromDiscussion(d));
  const expected = findings
    .slice()
    .sort((a, b) => {
      const order = ['critical', 'major', 'minor'] as const;
      const bySev = order.indexOf(a.severity) - order.indexOf(b.severity);

      if (bySev !== 0)
        return bySev;

      const byPath = a.filePath.localeCompare(b.filePath);

      if (byPath !== 0)
        return byPath;

      return (a.lineStart ?? 0) - (b.lineStart ?? 0);
    })
    .map((f) => findingFingerprint(f));
  assert.deepEqual(fps, expected);
});

void test('findingMarker regex round-trips fingerprint', () => {
  const fp = findingFingerprint(
    finding({ severity: 'major', category: 'bug', filePath: 'x.ts', message: 'm' }),
  );
  const body = `${findingMarker(fp)}\nbody`;
  const match = FINDING_MARKER_RE.exec(body);
  assert.equal(match?.[1], fp);
});

void test('GitLabPublisher: unavailable review is a playful note, not OK / 0 findings', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const summary =
    'Псс, я тут. Хотела всё как следует проревьюить, но ключи меня предали.\n\nКогда ключи обновят — позови меня: `@mira review`.';
  const result: ReviewResult = {
    verdict: 'ok',
    summary,
    findings: [],
    degradations: ['engine-unavailable'],
  };

  await publisher.publish({ job, result });

  const notes = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notes.length, 1);
  const body = notes[0]?.body ?? '';
  assert.ok(body.includes(SUMMARY_MARKER));
  assert.ok(body.includes('ключи меня предали'));
  assert.ok(body.includes('@mira review'));
  assert.doesNotMatch(body, /Хочешь обсудить ревью/);
  assert.equal(body.includes('можно мержить'), false);
  assert.equal(body.includes('Нашла:'), false);
  assert.equal(body.includes('Что не доглядела'), false);
  assert.equal((await writer.listDiscussions(job.projectId, job.mrIid)).length, 0);
});

void test('GitLabPublisher: presence ack is playful, stable on wait retry, updates on kind change', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });
  const wait = presenceAckResult('wait-joke', 'wait');
  const green = presenceAckResult('green-joke', 'green');

  await publisher.publish({ job, result: wait });
  const first = (await writer.listNotes(job.projectId, job.mrIid))[0]?.body ?? '';
  assert.ok(first.includes(SUMMARY_MARKER));
  assert.ok(first.includes('wait-joke'));
  assert.ok(first.includes(`<!-- mira:ack:${job.headSha}:wait -->`));
  assert.equal(first.includes('можно мержить'), false);

  await publisher.publish({ job, result: presenceAckResult('wait-joke-2', 'wait') });
  const second = (await writer.listNotes(job.projectId, job.mrIid))[0]?.body ?? '';
  assert.equal(second, first);

  await publisher.publish({ job, result: green });
  const third = (await writer.listNotes(job.projectId, job.mrIid))[0]?.body ?? '';
  assert.ok(third.includes('green-joke'));
  assert.ok(third.includes(`<!-- mira:ack:${job.headSha}:green -->`));
});

void test('GitLabPublisher: explicit rereview posts a new summary instead of editing the old one', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });

  await publisher.publish({ job, result: sampleResult({ verdict: 'ok', findings: [] }) });
  const firstId = (await writer.listNotes(job.projectId, job.mrIid))[0]?.id;

  await publisher.publish({
    job,
    result: presenceAckResult('перечитываю', 'rereview'),
    freshSummary: true,
  });
  let notes = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notes.length, 2);
  assert.ok(notes[0]?.body.includes('можно мержить'));
  assert.ok(notes[1]?.body.includes('перечитываю'));
  assert.ok(notes[1]?.body.includes(`<!-- mira:ack:${job.headSha}:rereview -->`));

  await publisher.publish({
    job,
    result: sampleResult({
      verdict: 'risks',
      findings: [resultFinding()],
      summary: 'на втором круге нашла',
    }),
    freshSummary: true,
  });
  notes = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notes.length, 2);
  assert.equal(notes[0]?.id, firstId);
  assert.ok(notes[0]?.body.includes('можно мержить'));
  assert.ok(notes[1]?.body.includes('есть риски'));
  assert.ok(notes[1]?.body.includes('на втором круге нашла'));
  assert.equal(notes[1]?.body.includes('перечитываю'), false);
});

void test('GitLabPublisher: verdict ok approves the reviewed SHA', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });

  await publisher.publish({ job, result: sampleResult({ verdict: 'ok', findings: [] }) });

  assert.deepEqual(writer.approvals, [
    { action: 'approve', projectId: job.projectId, mrIid: job.mrIid, sha: job.headSha },
  ]);
});

void test('GitLabPublisher: risks and blockers unapprove the bot', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });

  await publisher.publish({ job, result: sampleResult({ verdict: 'risks' }) });
  await publisher.publish({
    job,
    result: sampleResult({ verdict: 'blockers', findings: [resultFinding()] }),
  });

  assert.deepEqual(
    writer.approvals.map((item) => item.action),
    ['unapprove', 'unapprove'],
  );
});

void test('GitLabPublisher: presence and unavailable reviews skip approval', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({ writer });

  await publisher.publish({ job, result: presenceAckResult('wait-joke', 'wait') });
  await publisher.publish({ job, result: presenceAckResult('green-joke', 'green') });
  await publisher.publish({
    job,
    result: unavailableReviewResult('engine down'),
  });

  assert.equal(writer.approvals.length, 0);
});

void test('GitLabPublisher: approval failure does not fail comment publish', async () => {
  const writer = new FakeVcsWriter();
  writer.approveFail = new Error('HTTP 403');
  const warnings: Array<{ message: string; err?: unknown }> = [];
  const publisher = new GitLabPublisher({
    writer,
    logger: {
      info() {},
      warn(message, fields) {
        warnings.push({ message, err: fields?.['err'] });
      },
      error() {},
    },
  });

  await publisher.publish({ job, result: sampleResult({ verdict: 'ok', findings: [] }) });

  const notes = await writer.listNotes(job.projectId, job.mrIid);
  assert.equal(notes.length, 1);
  assert.equal(writer.approvals.length, 0);
  assert.equal(warnings[0]?.message, 'gitlab.approval_failed');
  assert.equal(warnings[0]?.err, 'HTTP 403');
});

void test('GitLabPublisher: inline fallback posts a general discussion when position is rejected', async () => {
  const writer = new FakeVcsWriter();
  writer.inlineFail = new Error('HTTP 400');
  const warnings: string[] = [];
  const position = {
    baseSha: 'base',
    startSha: 'start',
    headSha: job.headSha,
    newPath: 'src/a.ts',
    newLine: 10,
  };
  const publisher = new GitLabPublisher({
    writer,
    resolvePosition: () => position,
    logger: {
      info() {},
      warn(message) {
        warnings.push(message);
      },
      error() {},
    },
  });

  await publisher.publish({ job, result: sampleResult({ findings: [resultFinding()] }) });

  const discussions = await writer.listDiscussions(job.projectId, job.mrIid);
  assert.equal(discussions.length, 1);
  assert.equal(writer.positions.has(discussions[0]!.id), false);
  assert.equal(warnings[0], 'gitlab.publish.inline_fallback');
});

void test('GitLabPublisher: locale en uses the english chrome', async () => {
  const writer = new FakeVcsWriter();
  const publisher = new GitLabPublisher({
    writer,
    localeFor: () => 'en',
  });
  await publisher.publish({
    job,
    result: sampleResult({ findings: [], verdict: 'ok' }),
  });

  const body = (await writer.listNotes(job.projectId, job.mrIid))[0]?.body ?? '';
  assert.ok(body.includes('## Review'));
  assert.ok(body.includes('**Verdict: ok to merge**'));
  assert.ok(body.includes('`@mira check my fix`'));
  assert.equal(body.includes('Сделала ревью'), false);
});

function resultFinding(): Finding {
  return finding({
    severity: 'major',
    category: 'bug',
    filePath: 'src/a.ts',
    message: 'null deref',
    lineStart: 10,
  });
}
