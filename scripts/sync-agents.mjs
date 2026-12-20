#!/usr/bin/env node
// Keep AGENTS.md (Codex/dsh) and CLAUDE.md (Claude Code) in sync.
// The body after the sync marker block is identical; each file keeps its own
// marker block. Default: copy the newer file's body into the older one.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const START = '<!-- sync:start -->';
const END = '<!-- sync:end -->';
const FILES = { agents: join(repo, 'AGENTS.md'), claude: join(repo, 'CLAUDE.md') };

const argv = process.argv.slice(2);
let check = false;
let from = null;
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--check') check = true;
  else if (arg === '--from') {
    from = argv[++i];
    if (!FILES[from]) {
      console.error('--from must be agents or claude');
      process.exit(2);
    }
  } else if (arg === '--help' || arg === '-h') {
    console.log('usage: node scripts/sync-agents.mjs [--check] [--from agents|claude]');
    process.exit(0);
  } else {
    console.error(`unknown argument: ${arg}`);
    process.exit(2);
  }
}

function readEntry(path) {
  if (!existsSync(path)) {
    console.error(`missing file: ${path}`);
    process.exit(1);
  }
  const text = readFileSync(path, 'utf8');
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start < 0 || end < 0 || end < start) {
    return { path, text, head: null, body: text };
  }
  const head = text.slice(0, end + END.length).replace(/\s*$/, '') + '\n\n';
  const body = text.slice(end + END.length).replace(/^(?:\r?\n)+/, '');
  return { path, text, head, body };
}

const agents = readEntry(FILES.agents);
const claude = readEntry(FILES.claude);
const normalize = (value) => value.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';

if (check) {
  if (normalize(agents.body) !== normalize(claude.body)) {
    console.error('AGENTS.md and CLAUDE.md differ; run npm run sync-agents');
    process.exit(1);
  }
  console.log('OK: AGENTS.md and CLAUDE.md are in sync');
  process.exit(0);
}

if (normalize(agents.body) === normalize(claude.body)) {
  console.log('already in sync');
  process.exit(0);
}

let sourceName = from;
if (!sourceName) {
  const agentsTime = statSync(FILES.agents).mtimeMs;
  const claudeTime = statSync(FILES.claude).mtimeMs;
  if (agentsTime === claudeTime) {
    console.error('files differ and have the same mtime; pass --from agents or --from claude');
    process.exit(1);
  }
  sourceName = agentsTime > claudeTime ? 'agents' : 'claude';
}

const source = sourceName === 'agents' ? agents : claude;
const target = sourceName === 'agents' ? claude : agents;
const head = target.head ?? source.head;
if (!head) {
  console.error('source file has no sync marker block; add <!-- sync:start --> / <!-- sync:end -->');
  process.exit(1);
}
const body = normalize(source.body);
writeFileSync(target.path, `${head}${body}`);
console.log(`synced ${sourceName === 'agents' ? 'AGENTS.md -> CLAUDE.md' : 'CLAUDE.md -> AGENTS.md'}`);
