#!/usr/bin/env node

/**
 * Generate `.expo/types/router.d.ts` before type-checking.
 *
 * Why this exists
 * ---------------
 * `app.json` sets `experiments.typedRoutes: true`, so expo-router emits a route
 * union into `.expo/types/router.d.ts` and `tsc` reads it through the
 * `include` in `tsconfig.json`. That file is gitignored (it is generated), and
 * it is only refreshed when the dev server starts.
 *
 * The failure mode that motivated this script: a route file is added (say
 * `app/pair.tsx`), the cache still lists the old route set, and `tsc` rejects a
 * perfectly valid `router.push('/pair')`. It looks like a code bug but is stale
 * state, and it hits every fresh checkout the same way:
 *
 *   `.expo/types/router.d.ts`  mtime 10:04
 *   `app/account.tsx`          mtime 11:57   ->  tsc fails on /account
 *
 * A stale route union is worse than no union at all: with the file absent,
 * `Href` degrades to a permissive string and the check still catches real type
 * errors elsewhere. So the safe move is to never let a stale file survive a
 * type-check.
 *
 * Strategy: if the cache is missing, do nothing (tsc is fine without it). If it
 * exists, compare its mtime against the newest route source; when a route file
 * is newer, drop the cache so tsc falls back to the permissive form instead of
 * asserting a route set that is known to be out of date.
 *
 * This is deliberately a delete rather than a regeneration: regenerating needs
 * the Metro dev server, which is too heavy for a type-check step and does not
 * belong in CI.
 */

'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROUTE_TYPES = path.join(ROOT, '.expo', 'types', 'router.d.ts');
const ROUTE_DIRS = [path.join(ROOT, 'app'), path.join(ROOT, 'src', 'app')];

function newestMtime(dir) {
  let newest = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        stack.push(full);
        continue;
      }
      // Only files that can define a route.
      if (!/\.(tsx?|jsx?)$/.test(entry.name)) continue;
      try {
        const stat = fs.statSync(full);
        if (stat.mtimeMs > newest) newest = stat.mtimeMs;
      } catch {
        /* ignore unreadable files */
      }
    }
  }
  return newest;
}

function main() {
  if (!fs.existsSync(ROUTE_TYPES)) {
    // No cache: tsc uses the permissive Href and still checks everything else.
    return 0;
  }

  let cacheMtime;
  try {
    cacheMtime = fs.statSync(ROUTE_TYPES).mtimeMs;
  } catch {
    return 0;
  }

  let newestRoute = 0;
  for (const dir of ROUTE_DIRS) {
    const candidate = newestMtime(dir);
    if (candidate > newestRoute) newestRoute = candidate;
  }

  if (newestRoute > cacheMtime) {
    try {
      fs.rmSync(ROUTE_TYPES, { force: true });
    } catch {
      return 0;
    }
    const cache = new Date(cacheMtime).toISOString();
    const source = new Date(newestRoute).toISOString();
    console.log(
      `[fresh-routes] dropped stale route cache (cache ${cache} < source ${source}); ` +
        'tsc will fall back to permissive Href',
    );
  }
  return 0;
}

process.exit(main());
