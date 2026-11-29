import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Validate repository file links without fetching external sites or requiring a backend.
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '--', '*.md'],
  {
    encoding: 'utf8',
  },
)
  .trim()
  .split('\n')
  .filter(Boolean);
const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
const problems = [];
for (const file of files) {
  if (!existsSync(file)) continue;
  const markdown = readFileSync(file, 'utf8');
  for (const match of markdown.matchAll(/!?\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    const target = match[1]
      .trim()
      .replace(/^<([^>]+)>.*$/, '$1')
      .split(/\s+["']/)[0];
    if (/^(?:[a-z][a-z\d+.-]*:|#|\/\/)/i.test(target)) continue;
    const path = decodeURIComponent(target.split(/[?#]/)[0]);
    if (path && !existsSync(resolve(dirname(file), path)))
      problems.push(`${file}: missing link target ${path}`);
  }
  for (const match of markdown.matchAll(/\bnpm run ([\w:-]+)/g)) {
    if (!Object.hasOwn(scripts, match[1])) problems.push(`${file}: unknown npm script ${match[1]}`);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log(
    `Documentation checks passed: ${files.length} Markdown files; relative file links and npm scripts.`,
  );
}
