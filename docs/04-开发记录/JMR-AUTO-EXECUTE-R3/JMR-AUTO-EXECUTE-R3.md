# JMR 自动执行开关（R3）交付说明

> 变更：把「未授权」从一个只读标签，改成负责人可自主控制的开关
> 默认值：**关闭**
> 数据库：Schema **v6 未变**，未新增表/字段/索引

---

## 1. 为什么之前是「未授权」

JMR 的设计前提是**没有任何东西会自动批准自己**：

- `bridge.review()` 调用 `require_human_actor()`，拒绝 model / service / background 身份
- `scheduler.AUTO_TRIGGER_APPROVED = False` 是模块常量，不可配置
- 我此前误把「这是安全设计」当成「不需要开关」，这个判断是错的：负责人有权决定要不要放手

---

## 2. 现在是什么

**开关在：整理页 → 高级诊断与维护工具 → JMR 自动执行**

| 项目 | 行为 |
|---|---|
| 默认状态 | 关闭 |
| 可选类型 | 摘要整理 / 状态变更 / 冲突取值 / 合并记忆（逐类勾选） |
| 开启方式 | 勾选类型 → 开关 → **弹出风险确认弹窗** → 确认 |
| 后端要求 | `acknowledge_risk: true` 且至少一类建议，否则拒绝 |
| 关闭 | 随时可关，无附加条件 |
| 立即执行 | 开启后可手动触发一次，单次最多 20 条 |

---

## 3. 开启时提示的具体风险

弹窗原文：

```
开启自动执行？

开启后，所选类型的整理建议会被自动应用到记忆，不再逐条询问你。

仍然保留的保护：来源重校验、敏感信息拦截、审计留痕。

本次允许：摘要整理、状态变更

自动执行记录会标记为「负责人授权的自动化」，不会被当作人工批准。

[取消]  [确认开启]
```

每一类建议旁边还有单独的风险说明：

| 类型 | 风险说明 |
|---|---|
| 摘要整理 | 只生成摘要，不改记忆内容 |
| 状态变更 | 会修改单条记忆中的一个属性值 |
| 冲突取值 | 会在两条冲突记忆之间取值，另一条被标记 |
| 合并记忆 | 会合并多条记忆并改写内容，操作最重 |

---

## 4. 安全边界（代码级）

### 4.1 自动执行仍然走官方审核桥

```
自动执行
  → JmrAutoExecutor
  → bridge.review(automated=True)
      → require provenance / TTL / status
      → LifecycleService 写入
      → 审计
```

**没有一条路径直接写数据库。**

### 4.2 不伪装成人工批准

审计记录里：

```json
{
  "client_actor_claim": "owner-authorized-automation",
  "authentication_level": "OWNER_AUTHORIZED_AUTOMATION",
  "authorization_verification_result": "OWNER_AUTHORIZED_AUTOMATION",
  "automated": true
}
```

对比人工审核：

```json
{
  "client_actor_claim": "JarvisAI 审批",
  "authentication_level": "API_TOKEN_SHARED",
  "authorization_verification_result": "NOT_VERIFIED",
  "automated": false
}
```

**后来的人一眼能看出哪些是自动的。**

### 4.3 fail-closed 的细节

| 场景 | 行为 |
|---|---|
| 只在数据库里写 `enabled=true`，没有 `acknowledged_at` | 视为关闭 |
| `enabled=true` 但规则列表为空 | 视为关闭 |
| 提交未知规则名 | 整次 enable 被拒绝，状态不变 |
| 单条建议处理失败（来源变更/过期） | 跳过并记录 code，继续下一条 |
| P1 表缺失 | 返回「未做任何变更」，不抛 500 |

### 4.4 单次上限

`MAX_BATCH = 20`。防止一次跑飞改写整个记忆库。

---

## 5. 新增文件

### 后端

| 文件 | 作用 |
|---|---|
| `jme/app/jmr/auto_execute.py` | 状态读写、规则校验、风险文案常量 |
| `jme/app/jmr/auto_execute_runner.py` | 通过审核桥执行，带单次上限 |
| `jme/app/api/routes/jmr_auto_execute.py` | 4 个接口 |
| `jme/tests/test_jmr_auto_execute.py` | 13 例 |

### 前端

| 文件 | 作用 |
|---|---|
| `src/services/jmr/jmrAutoExecute.ts` | 响应映射、规则中文名 |
| `src/features/jmr/JmrAutoExecuteSection.tsx` | 开关界面 + 风险确认弹窗 |
| `tests/unit/jmrAutoExecute.test.ts` | 11 例 |

### 修改

| 文件 | 改动 |
|---|---|
| `jme/app/jmr/bridge.py` | `review()` 新增 `automated` 参数，审计标记自动化来源 |
| `jme/app/main.py` | 注册路由 |
| `jme/app/api/routes/__init__.py` | 导出路由 |
| `src/services/jme/jmeClient.ts` | 4 个方法 |
| `src/features/jmr/JmrWorkspace.tsx` | 挂载开关区块 |

---

## 6. 接口

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/v1/jmr/auto-execute` | 当前状态 + 风险文案 |
| POST | `/api/v1/jmr/auto-execute/enable` | 开启（需 `acknowledge_risk`） |
| POST | `/api/v1/jmr/auto-execute/disable` | 关闭 |
| POST | `/api/v1/jmr/auto-execute/run` | 立即执行一次 |

全部需要 `X-API-Token`。

---

## 7. 当前实际状态

- 提案：REJECTED 54 / RESOLVED 5 / VOID 10，**PENDING 0 条**
- 所以现在即使开启，点「立即执行」也不会有任何变更
- 开启后，后续新产生的建议才会被自动处理

---

## 8. 未做的事

| 项目 | 原因 |
|---|---|
| 定时自动执行 | 需要后台任务，本次没加；目前是「进入页面手动触发」 |
| 按提案单独排除 | 会显著增加复杂度，未做 |
| 撤销自动执行的结果 | 需要逆向操作支持，未做；建议先小范围试用 |
| 真机验证 | 未执行 |

---

## 9. 测试

| 项目 | 结果 |
|---|---|
| 后端 pytest | **1272 passed / 0 failed / 0 skipped**（P0-03A 专项 67/67） |
| 前端 tsc | 0 errors |
| jmrAutoExecute.test.ts | 11 passed |

后端覆盖：默认关闭、需确认风险、需选规则、拒绝未知规则、关闭无条件生效、
手改 enabled 但无确认视为关闭、规则规范化、未开启时 run 拒绝、
无待处理时是空操作、审计身份可辨认。
