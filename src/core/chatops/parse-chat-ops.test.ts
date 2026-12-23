import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseChatOps } from './parse-chat-ops.ts';

describe('parseChatOps', () => {
  it('never executes examples, reported commands or partial rewrites', () => {
    for (const body of [
      'Для примера напиши @mira review',
      'В инструкции сказано:\n@mira review',
      'Alice said @mira ignore deadbeef',
      'Do not type @mira describe',
      '@mira обнови описание — это просто пример',
      '@mira перепиши описание если билд прошел',
      '@mira update the description and run a review',
      '@mira обнови описание\nя просто цитирую',
      '@mira «review»',
      '@mira "describe"',
      '@mira review when ready?\nThis is just an example.',
    ])
      assert.equal(parseChatOps(body), undefined, body);
  });

  it('keeps polite direct requests and complete rewrites', () => {
    assert.deepEqual(parseChatOps('Привет, @mira review!'), { kind: 'review', full: false });
    assert.deepEqual(parseChatOps('Please @mira update the description.'), {
      kind: 'rewrite-description',
    });
    assert.deepEqual(parseChatOps('@mira, обнови описание MR!'), { kind: 'rewrite-description' });
  });

  it('parses plain @mira review', () => {
    assert.deepEqual(parseChatOps('@mira review'), {
      kind: 'review',
      full: false,
    });
  });

  it('parses @mira review --full', () => {
    assert.deepEqual(parseChatOps('@mira review --full'), {
      kind: 'review',
      full: true,
    });
  });

  it('accepts --full before review', () => {
    assert.deepEqual(parseChatOps('@mira --full review'), {
      kind: 'review',
      full: true,
    });
  });

  it('parses @mira ignore with fingerprint', () => {
    const fingerprint = 'a'.repeat(64);
    assert.deepEqual(parseChatOps(`@mira ignore ${fingerprint}`), {
      kind: 'ignore',
      fingerprint,
    });
  });

  it('returns undefined for ignore without fingerprint', () => {
    assert.equal(parseChatOps('@mira ignore'), undefined);
  });

  it('parses Russian review aliases as review', () => {
    assert.deepEqual(parseChatOps('@mira давай новое ревью'), {
      kind: 'review',
      full: false,
    });
    assert.deepEqual(parseChatOps('@mira ревью'), {
      kind: 'review',
      full: false,
    });
    assert.deepEqual(parseChatOps('@mira давай новое ревью --full'), {
      kind: 'review',
      full: true,
    });
  });

  it('does not treat a question about review as a review command', () => {
    assert.equal(parseChatOps('@mira что такое ревью'), undefined);
  });

  it('parses rewrite-description aliases', () => {
    assert.deepEqual(parseChatOps('@mira улучши мой mr сообщение'), {
      kind: 'rewrite-description',
    });
    assert.deepEqual(parseChatOps('@mira перепиши описание MR под текущий diff'), {
      kind: 'rewrite-description',
    });
    assert.deepEqual(parseChatOps('@mira improve the MR description'), {
      kind: 'rewrite-description',
    });
  });

  it('does not treat a question about the description as rewrite-description', () => {
    assert.equal(parseChatOps('@mira что написано в описании'), undefined);
  });

  it('returns undefined for unknown command', () => {
    assert.equal(parseChatOps('@mira foobar'), undefined);
  });

  it('returns undefined when @mira is absent', () => {
    assert.equal(parseChatOps('please run a review'), undefined);
  });

  it('is case-insensitive for mention and keywords', () => {
    assert.deepEqual(parseChatOps('@MIRA REVIEW --FULL'), {
      kind: 'review',
      full: true,
    });
    assert.deepEqual(parseChatOps('@Mira Ignore deadbeef'), {
      kind: 'ignore',
      fingerprint: 'deadbeef',
    });
  });

  it('finds command embedded in multi-line prose', () => {
    const body = [
      'Thanks for the update!',
      '',
      'Could you @mira review when ready?',
      'Appreciate it.',
    ].join('\n');

    assert.deepEqual(parseChatOps(body), {
      kind: 'review',
      full: false,
    });
  });

  it('parses help, status and describe only as the whole request', () => {
    assert.deepEqual(parseChatOps('@mira help'), { kind: 'help' });
    assert.deepEqual(parseChatOps('@mira Status!'), { kind: 'status' });
    assert.deepEqual(parseChatOps('@mira describe'), { kind: 'rewrite-description' });
    assert.equal(parseChatOps('@mira help me understand this'), undefined);
    assert.equal(parseChatOps('@mira status of the cache layer'), undefined);
  });

  it('parses unignore with fingerprint', () => {
    assert.deepEqual(parseChatOps('@mira unignore deadbeef'), {
      kind: 'unignore',
      fingerprint: 'deadbeef',
    });
    assert.equal(parseChatOps('@mira unignore'), undefined);
  });

  it('asks for help on a bare mention', () => {
    assert.deepEqual(parseChatOps('@mira'), { kind: 'help' });
    assert.deepEqual(parseChatOps('thanks\n@MIRA  \n'), { kind: 'help' });
  });

  it('prefers a real command over a bare mention on another line', () => {
    assert.deepEqual(parseChatOps('@mira\n@mira review'), { kind: 'review', full: false });
  });

  it('does not match @mirage or @mirabot', () => {
    assert.equal(parseChatOps('@mirage review'), undefined);
    assert.equal(parseChatOps('@mirabot review'), undefined);
  });

  it('tolerates extra whitespace between tokens', () => {
    assert.deepEqual(parseChatOps('  @mira   review   --full  '), {
      kind: 'review',
      full: true,
    });
    assert.deepEqual(parseChatOps('@mira  ignore  abc123  '), {
      kind: 'ignore',
      fingerprint: 'abc123',
    });
  });
});
