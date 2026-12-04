import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `scripts/fresh-routes.mjs` 的回归测试。
 *
 * 这个脚本存在的原因是一个真实事故：`origin/main` 新增了 `app/account.tsx`
 * 等页面但没重新生成 `.expo/types/router.d.ts`，于是 `tsc` 用着旧的 route
 * union 拒绝合法的 `router.push('/account')`——纯基线 tsc 就是红的，看起来
 * 像代码 bug，其实是过期生成物。
 *
 * 这里锁三件事：
 * 1. 缓存比路由源文件旧 → 删掉（让 Href 退化成宽松字符串，而不是断言一个已知
 *    过期的路由集合）；
 * 2. 缓存新鲜 → 保留；
 * 3. 没有缓存 → 不动，exit 0（tsc 无缓存也能过）。
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'fresh-routes.mjs');

/** 桩仓库：只放脚本需要的目录结构，不跑真实 expo。 */
function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-routes-'));
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  fs.mkdirSync(path.join(root, '.expo', 'types'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(root, 'scripts', 'fresh-routes.mjs'));
  return root;
}

function run(root) {
  const out = execFileSync(process.execPath, [path.join(root, 'scripts', 'fresh-routes.mjs')], {
    encoding: 'utf8',
  });
  return out;
}

function touch(file, secondsAgo) {
  const when = (Date.now() - secondsAgo * 1000) / 1000;
  fs.utimesSync(file, when, when);
}

describe('fresh-routes', () => {
  let root;

  beforeEach(() => {
    root = makeFixture();
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('drops a route cache older than the newest route file', () => {
    const route = path.join(root, 'app', 'index.tsx');
    fs.writeFileSync(route, 'export default function Page() { return null; }\n');
    const cache = path.join(root, '.expo', 'types', 'router.d.ts');
    fs.writeFileSync(cache, 'export declare const routes: never;\n');

    // Cache generated at T-600s, route edited at T-60s: cache is stale.
    touch(cache, 600);
    touch(route, 60);

    const output = run(root);
    expect(output).toContain('dropped stale route cache');
    expect(fs.existsSync(cache)).toBe(false);
  });

  it('keeps a cache that is newer than every route file', () => {
    const route = path.join(root, 'app', 'index.tsx');
    fs.writeFileSync(route, 'export default function Page() { return null; }\n');
    const cache = path.join(root, '.expo', 'types', 'router.d.ts');
    fs.writeFileSync(cache, 'export declare const routes: never;\n');

    touch(route, 600);
    touch(cache, 60);

    run(root);
    expect(fs.existsSync(cache)).toBe(true);
  });

  it('does nothing when there is no cache at all', () => {
    fs.writeFileSync(
      path.join(root, 'app', 'index.tsx'),
      'export default function Page() { return null; }\n',
    );

    // No throw, and nothing is created.
    run(root);
    expect(fs.existsSync(path.join(root, '.expo', 'types', 'router.d.ts'))).toBe(false);
  });

  it('ignores non-route files when looking for the newest route', () => {
    const route = path.join(root, 'app', 'index.tsx');
    fs.writeFileSync(route, 'export default function Page() { return null; }\n');
    const cache = path.join(root, '.expo', 'types', 'router.d.ts');
    fs.writeFileSync(cache, 'export declare const routes: never;\n');

    // A markdown file edited after the cache must not make the cache look stale,
    // so both the route source and the cache have to be older than the note.
    touch(route, 600);
    touch(cache, 300);
    const note = path.join(root, 'app', 'NOTES.md');
    fs.writeFileSync(note, '# notes\n');
    touch(note, 10);

    run(root);
    expect(fs.existsSync(cache)).toBe(true);
  });
});
