#!/usr/bin/env node
// Pull live Herdr config back into this repo: mods, the full layout, the theme
// and the managed settings/keys fragments. Personal paths are sanitized and
// runtime state is never copied. Run `npm run sync` from the repo root.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
let appHome = process.env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app');
let dryRun = false;

for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--app-home') {
    appHome = argv[++i];
    if (!appHome) {
      console.error('--app-home needs a path');
      process.exit(2);
    }
  } else if (arg === '--dry-run' || arg === '-n') {
    dryRun = true;
  } else if (arg === '--help' || arg === '-h') {
    console.log('usage: node scripts/sync.mjs [--app-home <dir>] [--dry-run]');
    process.exit(0);
  } else {
    console.error(`unknown argument: ${arg}`);
    process.exit(2);
  }
}

if (appHome.startsWith('~')) appHome = join(homedir(), appHome.slice(1));
appHome = resolve(appHome);

const MODS = ['appearance', 'code-editor', 'ce-tab-menu', 'ce-tree-menu', 'pane-equalize', 'tabs-plus', 'win-toast'];
const SKIP_NAMES = new Set(['gpui-kit.d.ts', 'jsconfig.json', 'VERIFY.md']);
const SKIP_DIRS = new Set(['.temp', 'node_modules', '.git']);
const SKIP_RE = /\.(bak|old)-\d+$|\.error$/;
const SETTINGS_KEYS = [
  'zoom',
  'font_size',
  'font_ligatures',
  'terminal_line_height',
  'terminal_cell_width',
  'terminal_scroll_speed',
  'minimum_contrast',
  'appearance',
];

const pending = [];
const warnings = [];

function addFile(src, dest, transform) {
  let text = readFileSync(src, 'utf8');
  if (transform) text = transform(text);
  pending.push({ src, dest, text });
}

function addText(dest, text) {
  pending.push({ src: null, dest, text });
}

function walk(dir, base, onFile) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walk(full, base, onFile);
    } else if (!SKIP_NAMES.has(name) && !SKIP_RE.test(name)) {
      onFile(full, relative(base, full));
    }
  }
}

function readJson(path, label) {
  if (!existsSync(path)) {
    warnings.push(`missing ${label}: ${path}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    console.error(`cannot parse ${label}: ${error.message}`);
    process.exit(1);
  }
}

function sanitizeTests(text) {
  const user = userInfo().username;
  const escaped = user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text
    .replace(new RegExp(`C:\\\\\\\\Users\\\\\\\\${escaped}`, 'g'), 'C:\\\\Users\\\\test')
    .replace(new RegExp(`C:/Users/${escaped}`, 'g'), 'C:/Users/test');
}

function placeholderBackground(text) {
  if (!/"image"\s*:\s*"/.test(text)) {
    warnings.push('layout has no root background image; left as-is');
    return text;
  }
  return text.replace(/("image"\s*:\s*")[^"]*(")/, '$1backgrounds/wallpaper.jpg$2');
}

for (const mod of MODS) {
  const dir = join(appHome, 'mods', mod);
  if (!existsSync(dir)) {
    warnings.push(`missing mod in app home: ${mod}`);
    continue;
  }
  walk(dir, dir, (file, rel) => {
    const posix = rel.replaceAll('\\', '/');
    const dest = join(repo, 'mods', mod, rel);
    const transform = mod === 'code-editor' && posix === 'tests/pure.test.mjs' ? sanitizeTests : undefined;
    addFile(file, dest, transform);
  });
}

const layout = join(appHome, 'layouts', 'main-equalize.json');
if (existsSync(layout)) {
  addFile(layout, join(repo, 'layouts', 'main-equalize.json'), placeholderBackground);
} else {
  warnings.push(`missing layout: ${layout}`);
}

const theme = join(appHome, 'themes', 'vercel-soft.json');
if (existsSync(theme)) {
  addFile(theme, join(repo, 'themes', 'vercel-soft.json'));
} else {
  warnings.push(`missing theme: ${theme}`);
}

const settings = readJson(join(appHome, 'settings.json'), 'settings.json');
if (settings) {
  const fragment = {};
  for (const key of SETTINGS_KEYS) {
    if (Object.prototype.hasOwnProperty.call(settings, key)) fragment[key] = settings[key];
  }
  addText(join(repo, 'fragments', 'settings-fragment.json'), `${JSON.stringify(fragment, null, 2)}\n`);
}

const keys = readJson(join(appHome, 'keys.json'), 'keys.json');
if (keys) {
  const fragment = {};
  if (keys.global?.['alt-e']) fragment.global = { 'alt-e': keys.global['alt-e'] };
  const terminal = {};
  for (const key of ['ctrl-c', 'ctrl-v']) {
    if (keys.terminal?.[key]) terminal[key] = keys.terminal[key];
  }
  if (Object.keys(terminal).length > 0) fragment.terminal = terminal;
  addText(join(repo, 'fragments', 'keys-fragment.json'), `${JSON.stringify(fragment, null, 2)}\n`);
}

const username = userInfo().username;
const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PERSONAL = [
  new RegExp(`C:[\\\\/]Users[\\\\/]${escapeRe(username)}(?![A-Za-z0-9._-])`, 'i'),
  /E:\\Develop_E/i,
  /tt-design-space-ai/i,
  /\bLetme\b/,
  /\b100\.77\./,
  /\blipengyue\b/i,
  /@163\.com/i,
];

const leaks = [];
for (const item of pending) {
  for (const re of PERSONAL) {
    const match = item.text.match(re);
    if (match) {
      const line = item.text.slice(0, match.index).split('\n').length;
      leaks.push(`${relative(repo, item.dest)}:${line}: ${match[0]}`);
    }
  }
}

if (leaks.length > 0) {
  console.error('sync aborted: personal data found');
  for (const leak of leaks) console.error(`  ${leak}`);
  process.exit(1);
}

const updated = [];
const added = [];
let unchanged = 0;

for (const item of pending) {
  const old = existsSync(item.dest) ? readFileSync(item.dest, 'utf8') : null;
  if (old === item.text) {
    unchanged += 1;
    continue;
  }
  if (old === null) added.push(relative(repo, item.dest));
  else updated.push(relative(repo, item.dest));
  if (!dryRun) {
    mkdirSync(dirname(item.dest), { recursive: true });
    writeFileSync(item.dest, item.text);
  }
}

console.log(`sync${dryRun ? ' (dry run)' : ''}: ${updated.length} updated, ${added.length} added, ${unchanged} unchanged`);
for (const path of updated) console.log(`  M ${path}`);
for (const path of added) console.log(`  A ${path}`);
for (const warning of warnings) console.warn(`  ! ${warning}`);

if (!dryRun && (updated.length > 0 || added.length > 0)) {
  console.log('Next: git diff -> npm run validate -> update CHANGELOG/manifest -> commit and tag');
}
