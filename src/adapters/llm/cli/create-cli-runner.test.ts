/** Generic CLI runner: argv, stdin prompt, stdout answer, fresh HOME. */
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LlmError, type LlmRunner, type LlmTask } from '../../../worker/ports/llm.ts';
import type { SecretSource } from '../secret-source.ts';
import { createCliRunner } from './create-cli-runner.ts';
import { parseCliParams } from './parse-cli-params.ts';

const FAKE_CLI = fileURLToPath(new URL('./testdata/fake-cli.mjs', import.meta.url));
const KEY = 'sk-cli-secret';
const key: SecretSource = { read: () => KEY };

function cmd(mode: string): string[] {
  return [process.execPath, FAKE_CLI, mode, '{{model}}'];
}

function task(params: Record<string, unknown>, overrides: Partial<LlmTask> = {}): LlmTask {
  return {
    model: 'm-1',
    messages: [
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'USER' },
    ],
    output: { type: 'text' },
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 30_000),
    params,
    ...overrides,
  };
}

function envNames(text: string): string[] {
  const names = JSON.parse(text) as string[];
  if (process.platform !== 'win32')
    return names;
  return names.map((name) => name.toUpperCase());
}

async function withRunner(
  run: (runner: LlmRunner, scratchRoot: string) => Promise<void>,
): Promise<void> {
  const scratchRoot = mkdtempSync(path.join(tmpdir(), 'mira-cli-'));
  try {
    await run(
      createCliRunner({ apiKey: key, scratchRoot, hostEnv: { ...process.env, LEAK_ME: 'x' } }),
      scratchRoot,
    );
  } finally {
    rmSync(scratchRoot, { recursive: true, force: true });
  }
}

async function expectError(
  run: Promise<unknown>,
  code: LlmError['code'],
  message: string,
): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof LlmError);
    assert.equal(error.code, code);
    assert.equal(error.message, message);
    return true;
  });
}

test('cli runner name and capabilities', async () => {
  await withRunner(async (runner) => {
    assert.equal(runner.name, 'cli');
    assert.deepEqual(runner.capabilities, { workspace: true, jsonSchema: false, tools: false });
  });
});

test('cli runner echoes model, stdin, home, and scratch cwd', async () => {
  await withRunner(async (runner) => {
    const body = JSON.parse((await runner.run(task({ command: cmd('echo') }))).text) as {
      model: string;
      cwd: string;
      home: string;
      stdin: string;
    };
    assert.equal(body.model, 'm-1');
    assert.equal(body.stdin, 'SYS\n\nUSER');
    assert.ok(body.home.endsWith(`${path.sep}home`));
    assert.ok(body.cwd.endsWith(`${path.sep}work`));
  });
});

test('cli runner uses the checkout unless cwd is scratch', async () => {
  await withRunner(async (runner, scratchRoot) => {
    const atCheckout = JSON.parse(
      (await runner.run(task({ command: cmd('echo') }, { workspaceDir: scratchRoot }))).text,
    ) as { cwd: string };
    assert.equal(realpathSync(atCheckout.cwd), realpathSync(scratchRoot));
    const atScratch = JSON.parse(
      (
        await runner.run(
          task({ command: cmd('echo'), cwd: 'scratch' }, { workspaceDir: scratchRoot }),
        )
      ).text,
    ) as { cwd: string };
    assert.ok(atScratch.cwd.endsWith(`${path.sep}work`));
  });
});

test('cli runner passes an allowlisted environment', async () => {
  await withRunner(async (runner) => {
    const names = envNames((await runner.run(task({ command: cmd('env') }))).text);
    assert.ok(names.includes('PATH'));
    assert.ok(names.includes('HOME'));
    assert.ok(names.includes('LANG'));
    if (process.platform === 'win32')
      assert.ok(names.includes('SYSTEMROOT'));
    assert.equal(names.includes('LEAK_ME'), false);
    assert.equal(names.includes('MIRA_TEST_KEY'), false);
    const extra = envNames(
      (await runner.run(task({ command: cmd('env'), env: { EXTRA: '1' } }))).text,
    );
    assert.ok(extra.includes('EXTRA'));
  });
});

test('cli runner puts the key only under keyEnv', async () => {
  await withRunner(async (runner) => {
    const withKey = await runner.run(task({ command: cmd('key'), keyEnv: 'MIRA_TEST_KEY' }));
    assert.equal(withKey.text, KEY);
    const without = await runner.run(task({ command: cmd('key') }));
    assert.equal(without.text, '');
  });
});

test('cli runner seeds HOME from the pack and leaves the source unchanged', async () => {
  const homeDir = mkdtempSync(path.join(tmpdir(), 'mira-cli-home-'));
  writeFileSync(path.join(homeDir, 'seed.txt'), 'seeded');
  try {
    await withRunner(async (runner) => {
      const outcome = await runner.run(task({ command: cmd('seed') }, { homeDir }));
      assert.equal(outcome.text, 'seeded');
      assert.equal(readFileSync(path.join(homeDir, 'seed.txt'), 'utf8'), 'seeded');
    });
  } finally {
    rmSync(homeDir, { recursive: true, force: true });
  }
});

test('cli runner removes its run directory', async () => {
  await withRunner(async (runner, scratchRoot) => {
    await runner.run(task({ command: cmd('echo') }));
    assert.deepEqual(readdirSync(scratchRoot), []);
  });
});

test('cli runner redacts the key from a non-zero exit', async () => {
  await withRunner(async (runner) => {
    await assert.rejects(
      runner.run(task({ command: cmd('fail'), keyEnv: 'MIRA_TEST_KEY' })),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.equal(error.code, 'internal');
        assert.ok(error.message.startsWith('CLI exited with code 3: boom'));
        assert.equal(error.message.includes(KEY), false);
        return true;
      },
    );
  });
});

test('cli runner stops a run that passes the deadline', { timeout: 15_000 }, async () => {
  await withRunner(async (runner) => {
    const started = Date.now();
    await expectError(
      runner.run(task({ command: cmd('hang') }, { deadlineAt: new Date(Date.now() + 300) })),
      'timeout',
      'CLI run passed the deadline',
    );
    assert.ok(Date.now() - started < 10_000);
  });
});

test('cli runner stops a run when the signal aborts', { timeout: 15_000 }, async () => {
  await withRunner(async (runner) => {
    const controller = new AbortController();
    const pending = runner.run(task({ command: cmd('hang') }, { signal: controller.signal }));
    setTimeout(() => controller.abort(), 200);
    await expectError(pending, 'aborted', 'CLI run aborted');
  });
});

test('cli runner rejects a signal that is already aborted', async () => {
  await withRunner(async (runner) => {
    const controller = new AbortController();
    controller.abort();
    await expectError(
      runner.run(task({ command: cmd('echo') }, { signal: controller.signal })),
      'aborted',
      'request aborted before start',
    );
  });
});

test('cli runner rejects output over 4 MiB', async () => {
  await withRunner(async (runner) => {
    await expectError(
      runner.run(task({ command: cmd('flood') })),
      'output',
      'CLI output exceeds 4 MiB',
    );
  });
});

test('cli runner reports a missing command', async () => {
  await withRunner(async (runner) => {
    await expectError(
      runner.run(task({ command: ['mira-no-such-cli-xyz'] })),
      'internal',
      'CLI command not found: mira-no-such-cli-xyz',
    );
  });
});

test('parseCliParams and validateParams report param problems', async () => {
  await withRunner(async (runner) => {
    const problems: Array<[Record<string, unknown>, string]> = [
      [{ command: ['ok'], extra: 1 }, 'unknown key "extra"'],
      [{}, 'command must be a non-empty list of strings'],
      [{ command: 'x' }, 'command must be a non-empty list of strings'],
      [{ command: [] }, 'command must be a non-empty list of strings'],
      [{ command: [1] }, 'command must be a non-empty list of strings'],
      [{ command: [''] }, 'command must be a non-empty list of strings'],
      [{ command: ['ok'], keyEnv: 'not-a-name' }, 'keyEnv must be an environment variable name'],
      [{ command: ['ok'], env: [] }, 'env must map variable names to strings'],
      [{ command: ['ok'], env: { bad: 'x' } }, 'env must map variable names to strings'],
      [{ command: ['ok'], env: { OK: 1 } }, 'env must map variable names to strings'],
      [{ command: ['ok'], env: { PATH: 'a' } }, 'env.PATH is set by the worker'],
      [{ command: ['ok'], env: { HOME: 'a' } }, 'env.HOME is set by the worker'],
      [
        { command: ['ok'], keyEnv: 'API_KEY', env: { API_KEY: 'x' } },
        'env.API_KEY clashes with keyEnv',
      ],
      [{ command: ['ok'], cwd: 'elsewhere' }, 'cwd must be workspace or scratch'],
    ];
    for (const [params, problem] of problems) {
      assert.equal(parseCliParams(params), problem);
      assert.equal(runner.validateParams?.(params), problem);
    }
    assert.deepEqual(parseCliParams({ command: ['x'] }), {
      command: ['x'],
      env: {},
      cwd: 'workspace',
    });
    assert.equal(runner.validateParams?.({ command: ['x'] }), undefined);
  });
});
