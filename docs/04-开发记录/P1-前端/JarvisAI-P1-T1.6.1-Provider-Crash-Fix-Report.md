# JarvisAI P1 — T1.6.1 Provider 页面运行时崩溃修复报告

> 执行时间：2026-11-10 +08:00
> 项目目录：`D:\JarvisAI`
> 类型：定向 Bug 修复（未重构、未删除功能、未提交 Git）
> 最终状态：**FIXED — 根因已复现、修复已验证**

---

## 1. 根因

`src/features/providers/ProviderEditScreen.tsx:67`（修复前）：

```ts
const models = useProviderStore(
  (state) => state.modelsByProvider[routeId] ?? [],
);
```

- 新建页路由 `app/providers/new.tsx` 没有 `id` 参数，`routeId` 回落为字符串 `'new'`。
- Store 的 `modelsByProvider` 中不存在键 `'new'`，`?? []` **每次 getSnapshot 调用都创建一个新的空数组字面量**。
- Zustand v5 基于 `useSyncExternalStore`，当 selector 返回值引用每次都变时，React 判定快照未缓存，于是持续重渲染：
  `The result of getSnapshot should be cached to avoid an infinite loop` → 随后 `Maximum update depth exceeded`。
- 日志中 `ProviderEditScreen.tsx:66` 与 `:392`（`Stack.Screen options`）都是这同一次无限渲染的落点，不是两个独立问题；`Stack.Screen` 的 `options` 对象本身每次渲染重建是正常范式，未改动。

**全项目排查**：对 `useProviderStore/useChatStore` 的所有 selector 做了 `?? []` / `[]` / `({...})` / `.filter/.map` 检索，只有这一处返回不稳定引用；`isTesting[routeId] ?? false` 返回原始值，`keyStatus/lastTest` 返回 Store 内既有引用，均稳定。

## 2. 修改文件

| 文件 | 修改 |
|---|---|
| `src/features/providers/ProviderEditScreen.tsx` | 新增模块级 `EMPTY_MODELS: readonly ModelConfig[] = []`，selector 改为 `?? EMPTY_MODELS`（引用恒定），并补 `ModelConfig` 类型导入与注释说明 |
| `tests/unit/providerEditScreen.test.tsx`（新增） | 回归测试：新建页渲染/输入/保存、编辑页预填与保存、API Key 只进 SecureStore |

未触碰聊天引擎、预算账本、Adapter、数据库迁移、T1.5/T1.6 其它页面。

## 3. 修复方案与验证

1. **修复**：选择器的兜底值改为模块级常量引用，`getSnapshot` 在数据缺失期间恒返回同一引用，订阅不再触发更新。
2. **复现验证**：临时还原 `?? []` 后运行新增测试，精确复现真机日志：
   - `The result of getSnapshot should be cached to avoid an infinite loop`
   - `Maximum update depth exceeded`
   恢复修复后同一测试通过。
3. **页面逻辑检查**：`useEffect` 初始化依赖 `[isCreate, provider]`，`provider` 为 Store 内对象引用（稳定）；`preferredPreset` 由 `useMemo` 派生；表单 state 与 Save 流程不构成回环；`Stack.Screen` 标题保留。

## 4. 测试结果

```text
相关套件（7 suites / 29 tests）:
  providerEditScreen · providerScreens · modelPicker · chatScreen
  chatStore · providerPersistence · chatRealFlow     → 全绿
全量 Jest:  31 suites / 209 tests passed
TypeScript: 0 error
Expo Doctor: 20/20 passed
Metro iOS:  HTTP 200，7,016,546 bytes（bundle 内确认 EMPTY_MODELS 修复生效）
```

T1.5/T1.6 功能回归：Provider 列表/新建/编辑/删除、连接测试入口、模型选择器、真实对话全链路测试均通过；SecureStore 密钥保存断言通过（`•••• 2345` 脱敏显示）；聊天与预算链路未受影响。

## 5. 能否重新真机验收

**可以。** 建议复验：
1. 打开 `设置 → Provider 管理 → 添加服务商`：不再红屏，可输入并保存。
2. 保存后自动跳转编辑页：标题、预填、模型/价格表单正常。
3. 返回列表确认新增项出现；进入已有项编辑保存正常。
4. 保存带 Key 的 Provider 后重进：密钥只显示脱敏尾部。
5. 顺带回归：聊天页顶部模型切换、发送一条真实消息的流式与预算流水。

工作区改动全部保留（51 项，含 T1.5/T1.6 未提交内容），本修复未提交 Git。
