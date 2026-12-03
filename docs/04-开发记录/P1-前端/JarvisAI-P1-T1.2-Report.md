# JarvisAI P1 — T1.2 正式工程初始化与基础骨架报告

> 执行日期：2026-11-09  
> 阶段：P1 / T1.2  
> 项目目录：`D:\JarvisAI`  
> 依据：`docs/spec/11-第一阶段实施指令.md`、`02`、`07`、`08`、`09`、`12`  
> 结论：**P1-T1.2 部分完成**。正式工程、四个 Tab、主题、基础组件、Logger/Redact、测试与密钥扫描已落地；`npm ci` 的 clean install 校验受 npm 镜像可选包缺口影响，`npm audit` 无法在 npmmirror 执行。建议人工确认后再进入 T1.3。

---

## 1. 执行摘要

### 完成情况

- [x] 正式工程目录初始化
- [x] Expo SDK 58 工程骨架
- [x] Expo Router 配置
- [x] 四个底部 Tab：对话、记忆、成本、设置
- [x] 基础主题系统（light / dark）
- [x] 基础 UI 组件
- [x] `src/utils/logger.ts` 与 `src/utils/redact.ts`
- [x] TypeScript 类型契约复制
- [x] Jest 测试结构与 14 个测试
- [x] `scripts/check-secrets.mjs`
- [x] `.gitignore` 完善
- [x] `npm install` 与 `package-lock.json`

### 阻断/未通过项

- `npm ci` 失败：npmmirror 缺少 `@noxcturnal/noxcturnal-win32-x64-msvc@0.1.12` 与 `@noxcturnal/noxcturnal-linux-arm64-gnu@0.1.12` 两个可选原生包。
- `npm audit --omit=dev` 无法执行：npmmirror 未实现 npm security audit endpoint。
- 未执行 `expo start`，未做真机验收（不属于 T1.2 验证范围，且用户禁止擅自真机验收）。
- 未执行 Git commit（按指令禁止）。

### 是否可以进入下一阶段

**暂不建议直接进入 T1.3。** 需先确认本报告第 7 节的 npm 镜像缺口与规格偏差处理方式。

---

## 2. 环境信息

| 项目 | 值 |
|---|---|
| Node.js | `v24.19.0` |
| npm | `11.17.0` |
| Expo SDK | `58.0.0` |
| expo | `58.0.23` |
| React | `19.3.0` |
| React DOM | `19.3.0`（为 expo-router peer 解析显式加入） |
| React Native | `0.88.1` |
| TypeScript | `6.0.3` |
| expo-router | `58.0.30` |
| Expo CLI | `58.1.19` |
| 操作系统 | Windows 10 Pro 19045，64 位 |
| Git | `2.55.0.windows.5` |
| iPhone / iOS / Expo Go | iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.5（用户确认；本阶段未真机运行） |
| npm registry | `https://registry.npmmirror.com`（未切换） |

---

## 3. 文件变更

### 3.1 新增文件

#### 根目录配置（6）

```text
.gitignore
app.json
jest.config.js
package.json
package-lock.json
tsconfig.json
```

#### Expo Router 路由（12）

```text
app/_layout.tsx
app/+not-found.tsx
app/(tabs)/_layout.tsx
app/(tabs)/index.tsx
app/(tabs)/memory.tsx
app/(tabs)/budget.tsx
app/(tabs)/settings.tsx
app/chat/[id].tsx
app/models/index.tsx
app/ledger.tsx
app/backup.tsx
app/recovery.tsx
```

#### 资源（6）

```text
assets/android-icon-background.png
assets/android-icon-foreground.png
assets/android-icon-monochrome.png
assets/favicon.png
assets/icon.png
assets/splash-icon.png
```

#### `src/`（16）

```text
src/components/ui/Banner.tsx
src/components/ui/Button.tsx
src/components/ui/Card.tsx
src/components/ui/EmptyState.tsx
src/components/ui/GroupedSection.tsx
src/components/ui/LoadingState.tsx
src/components/ui/ProgressBar.tsx
src/components/ui/Row.tsx
src/components/ui/Screen.tsx
src/components/ui/SegmentedControl.tsx
src/components/ui/index.ts
src/constants/theme.ts
src/hooks/useColorTheme.ts
src/types/jarvis-contracts.d.ts
src/utils/logger.ts
src/utils/redact.ts
```

#### 脚本与测试（6）

```text
scripts/check-secrets.mjs
tests/unit/components.test.tsx
tests/unit/logger.test.ts
tests/unit/redact.test.ts
tests/unit/smoke.test.ts
tests/unit/theme.test.ts
```

#### 本报告

```text
deliverables/JarvisAI-P1-T1.2-Report.md
```

新增文件合计：**46 个**（不含本报告）。

### 3.2 修改文件

| 文件 | 修改内容 |
|---|---|
| `docs/DEVELOPMENT.md` | 新增 T1.2 依赖锁定、兼容性调整、npm 镜像缺口记录；更新 Git 分支为 `main`。相对 T1.1 前基线为 48 行新增、0 行删除；T1.1 内容保留 |

### 3.3 跳过文件

| 文件/目录 | 原因 |
|---|---|
| 模板 `.git/` | 使用正式仓库 `D:\JarvisAI\.git`，不复制模板仓库 |
| 模板 `LICENSE` | 不在批准清单内 |
| 模板 `App.tsx` / `index.ts` | 使用 Expo Router，`main` 为 `expo-router/entry`，不需要根入口 |
| 模板 `README.md` | 模板未提供；项目原有 `README.md` 未覆盖 |
| `babel.config.js` | 模板未提供；Expo SDK 58 默认配置可用，未擅自创建 |
| `app/(tabs)/cost.tsx` | 按 `docs/spec/02` 使用 `budget.tsx` |
| `src/theme/` | 按 `docs/spec/07` 使用 `src/constants/theme.ts` |
| 根 `index.ts` | 按 Expo Router 规格不使用 |

### 3.4 未完成文件/事项

- 未创建 `babel.config.js`（当前不需要；如后续需要再单独确认）。
- 未创建 ESLint 配置，`lint` 脚本未执行。
- 未创建数据库、迁移、Provider、预算、记忆、备份等业务文件。
- 未创建 `eas.json`。
- 未创建任何 `.env` 或真实密钥文件。

---

## 4. 依赖情况

### 4.1 直接依赖

| 包 | 实际版本 |
|---|---|
| `expo` | `58.0.23` |
| `expo-router` | `58.0.30` |
| `expo-status-bar` | `58.0.4` |
| `expo-linking` | `58.0.16` |
| `expo-constants` | `58.0.15` |
| `expo-sqlite` | `58.0.15` |
| `expo-secure-store` | `58.0.2` |
| `expo-file-system` | `58.0.13` |
| `expo-crypto` | `58.0.7` |
| `expo-clipboard` | `58.0.4` |
| `expo-symbols` | `58.0.4` |
| `expo-font` | `58.0.11` |
| `react` | `19.3.0` |
| `react-dom` | `19.3.0` |
| `react-native` | `0.88.1` |
| `react-native-safe-area-context` | `5.11.1` |
| `react-native-screens` | `4.30.1` |
| `zustand` | `5.1.0` |
| `@noble/hashes` | `2.4.0` |

### 4.2 开发依赖

| 包 | 实际版本 |
|---|---|
| `typescript` | `6.0.3` |
| `jest` | `30.5.2` |
| `jest-expo` | `58.0.14` |
| `@types/jest` | `30.0.0` |
| `@types/react` | `19.3.0` |
| `@testing-library/react-native` | `14.1.0` |

### 4.3 lockfile 检查

| 检查项 | 结果 |
|---|---|
| `npm install` | 成功，退出码 0 |
| `lockfileVersion` | 3 |
| 包条目 | 1109 |
| 根 `dependencies` / `devDependencies` 与 `package.json` 一致 | 是 |
| resolved 主机 | 1109/1109 均为 `registry.npmmirror.com` |
| 缺失 `integrity` | 0 |
| 缺失 `resolved` | 0 |
| `npm ls --depth=0` | 无缺失/无 invalid |
| `package-lock.json` SHA256 | `33EAEC77E76E27A45C1727C2560E7C6B1B0739ABFDB740BA69335A929E6E08A0` |

### 4.4 已知依赖问题

1. **`npm ci` clean install 校验失败**  
   npmmirror 缺少：
   - `@noxcturnal/noxcturnal-win32-x64-msvc@0.1.12`
   - `@noxcturnal/noxcturnal-linux-arm64-gnu@0.1.12`

   这两个包是 `@expo/metro-config` → `noxcturnal` 的可选原生 worker。官方 npm registry 有 0.1.12，但当前镜像没有；按要求未切换 npm 源。  
   影响：`npm ci` 无法完成 lockfile 校验；默认 Expo 配置未启用 `experiments.noxcturnalTransformWorker`，`npm install` 和当前检查可用，但未验证 `expo start`。`require('noxcturnal')` 当前会因缺少 Windows x64 原生包而失败。

2. **`npm audit --omit=dev` 无法执行**  
   npmmirror 返回 `[NOT_IMPLEMENTED] /-/npm/v1/security/*`。未切换源，因此未能给出漏洞审计结果。

3. **`@parcel/watcher` install script 警告**  
   npm 11 的 allow-scripts 机制提示 `@parcel/watcher@2.6.0` 的安装脚本未审批；未发现当前检查因此失败。

4. **peer 解析调整**  
   初装时 `react-dom@19.3.1` 与 `react@19.3.0` 产生 peer 冲突；已显式加入 `react-dom@19.3.0`，`npm ls --all` 未再发现 invalid。

---

## 5. 测试情况

### 5.1 TypeScript

```text
npx tsc --noEmit
→ 0 error，退出码 0
```

处理过的配置问题：

- TypeScript 6.0.3 对 `baseUrl` 报 TS5101 弃用错误；已加入 `ignoreDeprecations: "6.0"`，保留规格要求的 `baseUrl` / `paths`。
- 测试文件改用 `@jest/globals` 显式导入，避免 Expo `moduleDetection: "force"` 下 Jest 全局类型不可用。

### 5.2 Expo Doctor

```text
npx expo-doctor
→ 20/20 checks passed. No issues detected!
```

初次检查发现并修复：

- `tsc` 脚本与 `node_modules/.bin/tsc` 冲突：脚本改名为 `typecheck`。
- `app.json` 的 `newArchEnabled` 被 SDK 58 schema 拒绝：已移除；SDK 58 模板本身也未包含该字段。

### 5.3 Jest

```text
npx jest --runInBand
→ Test Suites: 5 passed, 5 total
→ Tests: 14 passed, 14 total
→ 退出码 0
```

测试覆盖：

- `tests/unit/smoke.test.ts`：测试环境可运行
- `tests/unit/redact.test.ts`：Key、Bearer、长十六进制串脱敏
- `tests/unit/logger.test.ts`：日志脱敏、循环元数据不抛错
- `tests/unit/theme.test.ts`：深浅色 token、4 点间距、字号/行高、圆角
- `tests/unit/components.test.tsx`：Button 点击/禁用、EmptyState 渲染与操作

说明：`@testing-library/react-native@14.1.0` 已内置 matchers，规格中的 `@testing-library/react-native/extend-expect` 路径不存在，已移除该 `setupFilesAfterEnv` 配置；这是工具版本兼容调整，不降低测试覆盖。

### 5.4 密钥扫描

```text
node scripts/check-secrets.mjs
→ scanned 71 files; skipped 8 files
→ PASS: no potential secrets found.
→ 退出码 0
```

扫描规则覆盖：

- `sk-` 风格 API Key
- `Bearer` token
- PEM 私钥块

扫描器只输出文件路径、行号、列号和风险类别；不打印疑似密钥内容；不修改文件。测试占位符使用 `sk-test-` / `Bearer test-` 前缀豁免。

### 5.5 Expo Router / 配置检查

```text
npx expo config --type public
→ sdkVersion: 58.0.0
→ name: JarvisAI
→ slug: jarvisai
→ scheme: jarvisai
→ plugins: expo-router, expo-sqlite (enableFTS: true)
→ experiments.typedRoutes: true
→ ios.bundleIdentifier: com.example.jarvisai
→ ios.supportsTablet: false
```

### 5.6 未执行的验证

- 未执行 `npx expo start --clear`。
- 未执行 iPhone 真机 Expo Go 验收。
- 未执行 `npm run lint`（ESLint 未安装）。
- 未执行 `npm ci` 成功验证（受镜像缺口阻断）。

---

## 6. Git 情况

| 项目 | 结果 |
|---|---|
| 当前分支 | `main` |
| 分支操作 | 从 `master` 执行 `git branch -m main`，未删除/重建 `.git` |
| 首次提交 | **未执行** |
| 当前状态 | 全部文件为 untracked；无 commit |
| 原有文件删除 | 无 |
| 原有文件非预期修改 | 无 |
| `README.md` | 哈希未变 |
| `docs/CHANGELOG.md` | 哈希未变 |
| `docs/spec/**` | 23 个基线文件哈希全部未变 |
| SQL / TypeScript 契约 | 未修改；`src/types/jarvis-contracts.d.ts` 与源文件 SHA256 一致 |
| 临时脚手架 | 仍保留在 `%TEMP%\jarvis-scaffold`，未删除、未复制 |

已修改的原有文件只有 `docs/DEVELOPMENT.md`；其余原有文档均保持原哈希。

---

## 7. 风险清单

### 已解决

| 风险 | 处理 |
|---|---|
| React DOM peer 冲突 | 显式加入 `react-dom@19.3.0`，与 React 19.3.0 匹配 |
| Expo Doctor 的 `tsc` 脚本冲突 | 脚本改名 `typecheck`，直接命令仍为 `npx tsc --noEmit` |
| `newArchEnabled` schema 错误 | 按 SDK 58 schema 移除该字段 |
| Jest extend-expect 路径不存在 | RNTL 14 内置 matchers，移除旧 setup 路径 |
| TypeScript 6 `baseUrl` 弃用错误 | 加入 `ignoreDeprecations: "6.0"` |
| 根入口冲突 | 使用 `expo-router/entry`，不复制 `App.tsx` / `index.ts` |

### 未解决 / 需人工确认

| 风险 | 影响 | 建议 |
|---|---|---|
| npmmirror 缺少 noxcturnal 两个可选原生包 | `npm ci` 失败；默认配置未启用该实验 worker，但 `expo start` 未验证 | 等待镜像同步；或经你确认后仅对 `@noxcturnal` scope 使用官方 npm registry。不得擅自切换全局源 |
| `npm audit` 不可用 | 无法给出漏洞审计结果 | 等镜像支持 audit，或经确认后使用官方 registry 临时审计 |
| `noxcturnal` 原生 worker 未验证 | 若后续启用 `experiments.noxcturnalTransformWorker`，Windows x64 可能失败 | T1.3 前决定是否保持默认关闭 |
| 未执行 `expo start` | 尚未证明 Metro 能完整打包本项目 | 按 P1 门禁在后续阶段执行；本阶段不擅自启动 |
| `expo-symbols` 真机可用性未验证 | Tab 图标可能需要回退 `@expo/vector-icons` | 真机走查时确认 |
| `newArchEnabled` 被移除 | 与规格文字不完全一致 | 需你确认接受 SDK 58 schema 的实际要求 |
| `tsc` 脚本改名为 `typecheck` | 与规格脚本名不完全一致 | 需你确认；直接命令 `npx tsc --noEmit` 未变 |
| `react-dom` 为额外直接依赖 | 依赖清单比规格多一项 | 需你确认；它是 expo-router peer 解析所需 |
| 阴影/导航主题 | 使用自定义主题 token，未引入 React Navigation ThemeProvider | 真机走查时确认深色导航栏效果 |

---

## 8. 阶段结论

**P1-T1.2：部分完成。**

已完成正式工程骨架、Expo Router、四个 Tab、主题、基础组件、Logger/Redact、类型契约、Jest、密钥扫描、`.gitignore` 与依赖安装。  
未完全通过的是 clean install 可复现性（`npm ci` 受 npmmirror 可选包缺口影响）与 npm 漏洞审计（镜像不支持），且尚未进行 `expo start` / 真机运行验证。

**建议：先由用户确认第 7 节的镜像处理方式与规格偏差，再决定是否进入 T1.3。** 在确认前不执行 T1.3、不提交 Git、不启动真机验收。
