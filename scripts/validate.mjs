#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const skipDirs = new Set(['.git', 'node_modules', '.temp']);
const jsonFiles = [];
const jsFiles = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (skipDirs.has(entry)) continue;
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      walk(path);
    } else if (entry.endsWith('.json')) {
      jsonFiles.push(path);
    } else if (entry.endsWith('.js') || entry.endsWith('.mjs')) {
      jsFiles.push(path);
    }
  }
}

walk(root);

let failed = false;

for (const file of jsonFiles) {
  try {
    JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    failed = true;
    console.error(`JSON FAIL ${relative(root, file)}: ${error.message}`);
  }
}

for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failed = true;
    const detail = error.stderr ? error.stderr.toString().trim() : error.message;
    console.error(`JS FAIL ${relative(root, file)}: ${detail}`);
  }
}

if (failed) process.exit(1);
console.log(`OK: ${jsonFiles.length} JSON and ${jsFiles.length} JS files`);
