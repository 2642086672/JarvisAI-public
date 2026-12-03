"""Generate JARVIS-NEXT-01-GIT-STATUS.md from the captured git output."""
from __future__ import annotations

import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
STATUS = os.path.join(ROOT, "deliverables", "evidence", "jarvis-next-01", "git-status-final.txt")
DIFFSTAT = os.path.join(ROOT, "deliverables", "evidence", "jarvis-next-01", "git-diff-stat-final.txt")
OUT = os.path.join(ROOT, "JARVIS-NEXT-01-GIT-STATUS.md")

with open(STATUS, encoding="utf-8", errors="replace") as handle:
    status = handle.read().strip()
with open(DIFFSTAT, encoding="utf-8", errors="replace") as handle:
    diffstat = handle.read().strip()

body = f"""# JARVIS-NEXT-01 Git 状态

> 日期：2026-11-18
> 仓库：`D:/JarvisAI`
> 分支：`main`
> HEAD：`71311ede10b160865ffcd42d3e5117a524fde452`
> 最新提交：`feat(JW-03-R1): protect approved memories and drop the PATCH bridge`（2026-11-16 19:38:15 +0800）

---

## 1. 结论

| 项目 | 状态 |
|---|---|
| 是否提交 | **否** |
| 是否推送 | **否** |
| 是否部署 | **否** |
| 是否切换分支 | **否** |
| 是否 reset / clean / stash | **否** |
| 是否删除既有未提交文件 | **否** |
| 工作区 | **仍然 dirty（任务前即 dirty，本轮保留全部既有修改）** |
| 数据库 Schema | **v6，未迁移** |
| 数据库记录数 | **分析前后一致** |

---

## 2. 任务前状态

- 任务开始时工作区已存在大量未提交修改与未跟踪文件（来自 JMR-FINISH-01、JME-AUTO-GOVERNANCE-01、JARVIS-CORE-FINISH-01 等前序任务）。
- 本轮没有假设工作区干净，也没有清理、回退或覆盖这些修改。
- 任务前 `git status --short` 已保存；本轮只在明确属于 NEXT-01 的文件上追加修改。

---

## 3. 本轮变更范围

### 3.1 本轮修改的既有文件

| 文件 | 变更 |
|---|---|
| `app.json` | 增加 iOS `buildNumber: "1"`，供关于页读取真实 Build |
| `app/_layout.tsx` | 注册 `/about`、`/licenses` 两个 Stack 页面标题 |
| `app/(tabs)/memory.tsx` | “待处理”改为“整理”；移除重复的治理 UI，委派给整理中心；修正概览计数标签 |
| `app/(tabs)/settings.tsx` | 关于入口改为 `/about`；版本/Build 动态读取；修正过时文案 |
| `SMALL-ISSUES-BACKLOG.md` | DEVICE-B01 标记已解决；追加 NEXT01-B01~B09 |
| `tests/unit/memoryScreen.test.tsx` | 适配“整理”Tab；增加整理中心委派断言 |
| `tests/unit/settingsScreen.test.tsx` | 增加关于入口与动态版本断言 |
| `docs/IOS-UI-AND-INTERACTION.md` | 更新记忆/整理/关于页说明 |
| `docs/JMR.md` | 修正“无 HTTP/无 iOS 页面”的过时说明 |
| `jme/tests/test_jmr_review_bridge.py`（未跟踪文件） | 增加 2 个审核权限/审计回归测试 |

### 3.2 本轮新增文件

| 文件 | 用途 |
|---|---|
| `app/about.tsx` | 关于页路由 |
| `app/licenses.tsx` | 开源许可路由 |
| `src/features/about/AboutScreen.tsx` | 关于页 UI |
| `src/features/about/LicensesScreen.tsx` | 许可证列表与全文 |
| `src/services/appInfo.ts` | 动态版本/Build/运行环境读取 |
| `src/constants/thirdPartyLicenses.ts` | 由脚本从 node_modules 生成的 19 个直接依赖许可证 |
| `src/features/jmr/memoryCareModel.ts` | 整理中心纯展示模型 |
| `src/features/jmr/JmrWorkspace.tsx`（替换） | 智能记忆整理中心 |
| `src/stores/jmrStore.ts`（追加） | 已结束提案历史读取 |
| `tests/unit/appInfo.test.ts` | 版本读取测试 |
| `tests/unit/aboutScreen.test.tsx` | 关于页测试 |
| `tests/unit/licensesScreen.test.tsx` | 许可证测试 |
| `tests/unit/jmrWorkspace.test.tsx`（重写） | 整理中心测试 |
| `JMR-HISTORICAL-62-ANALYSIS.md` | 62 条分析 |
| `JMR-HISTORICAL-62-DECISION-PLAN.md` | 62 条决策方案 |
| `JMR-HISTORICAL-62-DETAILS.csv` | 62 条逐条明细 |
| `deliverables/analysis/` | 只读分析原始数据、脚本、统计 |
| `deliverables/evidence/jarvis-next-01/` | 测试日志、bundle 日志、Git 快照 |

> `src/features/jmr/`、`src/stores/jmrStore.ts`、`src/types/jmr.ts` 等在前序任务中已是未跟踪文件；本轮在其上修改，未删除既有实现。

---

## 4. 最终 `git status --short`

```text
{status}
```

> 该列表包含前序任务的未提交修改与本轮修改，不能全部归因于 JARVIS-NEXT-01。

---

## 5. 最终 `git diff --stat`

```text
{diffstat}
```

> 同上：diff 中包含前序任务的未提交改动。本轮没有提交，因此无法用单一 commit 区分。

---

## 6. 未执行的 Git 操作

- `git reset --hard`
- `git clean`
- `git checkout -- .` / 宽泛 checkout
- `git stash`
- `git commit`
- `git push`
- `git rebase` / `git merge`
- 分支切换
- 历史改写
- 删除既有未提交文件
- 部署或自动发布

---

## 7. 数据库与 Git 的关系

- `jme/data/jme.db` 未被本轮写入；62 条提案仍为 PENDING。
- 数据库不在本轮 Git 变更中（如被 `.gitignore` 忽略或未跟踪，以仓库规则为准）。
- 没有执行迁移、重建、清空、VACUUM 或索引变更。
- 详见 `JARVIS-NEXT-01-TEST-REPORT.md` §5 与 `JMR-HISTORICAL-62-ANALYSIS.md` §2.2。

---

## 8. 复现

```powershell
cd D:/JarvisAI
git rev-parse --show-toplevel
git branch --show-current
git rev-parse HEAD
git status --short
git diff --stat
```

---

## 9. 结论

本轮所有改动保留在工作区，未提交、未推送、未部署。工作区仍然 dirty，且 dirty 状态包含前序任务与本报任务，负责人验收时应按文件边界审阅，不要用 `git checkout .` 或 `git clean` 清理。
"""

with open(OUT, "w", encoding="utf-8", newline="\n") as handle:
    handle.write(body)
print("wrote", OUT, "status lines", len(status.splitlines()))
