#!/usr/bin/env node
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../extensions/ab-connect/', import.meta.url));
const home = process.env.HOME;
if (!home?.startsWith('/')) throw new Error('HOME must be an absolute path');
const destination = resolve(home, 'Applications/chrome-use-extension');
const parent = dirname(destination);
mkdirSync(parent, { recursive: true });

// These privileged pages have no entry point in the fork.
const disabledPages = new Set(['sidepanel.html', 'inspect-frame.html']);
const staging = mkdtempSync(join(parent, '.chrome-use-extension-'));
const next = join(staging, 'next');
const previous = join(staging, 'previous');
let preservePrevious = false;
try {
  cpSync(source, next, {
    recursive: true,
    filter(path) {
      if (lstatSync(path).isSymbolicLink()) throw new Error(`Unexpected symlink: ${path}`);
      const name = basename(path);
      return !name.endsWith('.test.js') && name !== 'test-i18n.js' && !name.startsWith('.') && !disabledPages.has(name);
    },
  });
  if (existsSync(destination)) renameSync(destination, previous);
  try {
    renameSync(next, destination);
  } catch (error) {
    if (existsSync(previous)) {
      preservePrevious = true;
      renameSync(previous, destination);
      preservePrevious = false;
    }
    throw error;
  }
  console.log(destination);
} finally {
  if (preservePrevious) console.error(`Previous extension is at ${previous}`);
  else rmSync(staging, { recursive: true, force: true });
}
