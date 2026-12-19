// Reports relative Markdown links under docs/, examples/, and the root README that point to missing files.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const roots = ['docs', 'examples', 'README.md', 'AGENTS.md'];
const files = [];
function walk(entry) {
  if (!existsSync(entry))
    return;
  if (statSync(entry).isDirectory()) {
    for (const name of readdirSync(entry)) walk(path.join(entry, name));
    return;
  }
  if (entry.endsWith('.md'))
    files.push(entry);
}
roots.forEach(walk);

const link = /\]\(([^)\s]+)\)/g;
let broken = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(link)) {
    const target = match[1];
    if (/^(https?:|mailto:|#)/.test(target))
      continue;
    const clean = decodeURIComponent(target.split('#')[0]);
    if (clean === '')
      continue;
    const resolved = path.resolve(path.dirname(file), clean);
    if (!existsSync(resolved)) {
      broken += 1;
      console.log(`${file}: ${target}`);
    }
  }
}
console.log(broken === 0
  ? 'links ok'
  : `${broken} broken link(s)`);
process.exitCode = broken === 0
  ? 0
  : 1;
