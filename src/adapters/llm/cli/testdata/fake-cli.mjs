// Test double for the cli engine: node fake-cli.mjs <mode> [model]
import { readFileSync } from 'node:fs';
import path from 'node:path';

const [mode = 'echo', model = ''] = process.argv.slice(2);
const chunks = [];

function reply() {
  const stdin = Buffer.concat(chunks).toString('utf8');
  switch (mode) {
    case 'echo': {
      process.stdout.write(
        JSON.stringify({ model, cwd: process.cwd(), home: process.env.HOME, stdin }),
      );
      break;
    }
    case 'env': {
      process.stdout.write(JSON.stringify(Object.keys(process.env)));
      break;
    }
    case 'key': {
      process.stdout.write(process.env.MIRA_TEST_KEY ?? '');
      break;
    }
    case 'seed': {
      process.stdout.write(readFileSync(path.join(process.env.HOME ?? '', 'seed.txt'), 'utf8'));
      break;
    }
    case 'reply': {
      process.stdout.write(process.env.MIRA_TEST_REPLY ?? '');
      break;
    }
    case 'fail': {
      process.stderr.write(`boom ${process.env.MIRA_TEST_KEY ?? ''}`);
      process.exitCode = 3;
      break;
    }
    case 'flood': {
      process.stdout.write('x'.repeat(5 * 1024 * 1024));
      break;
    }
    case 'hang': {
      setInterval(() => {
        // Stay alive until the runner kills the process.
      }, 1000);
      break;
    }
    default: {
      process.stderr.write(`unknown mode ${mode}`);
      process.exitCode = 2;
    }
  }
}

process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', reply);
