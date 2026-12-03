# JMR-FINISH-01 测试证据索引

最终有效证据：

| 文件 | 说明 |
|---|---|
| `backend-baseline.xml` | 开工前基线：998 收集 / 995 通过 / 3 失败 / 0 跳过 |
| `backend-final5.xml` / `.log` | **最终全量：1023 / 1023 / 0 失败 / 0 跳过；门禁 27/27 + 40/40** |
| `jmr01-review-final3.xml` | 独立验收 Agent 最终复跑：1023 / 1023 / 0 / 0 |
| `frontend-tsc.log` | `npx tsc --noEmit`，退出码 0 |
| `frontend-jest.log` | Jest 467 通过 / 4 跳过 / 0 失败 |

`backend-run1/2/3`、`backend-final/final2/final3/final4` 与 `jmr01-review-baseline/final/final2` 是开发过程中的迭代记录，保留用于可追溯；最终结论只引用上表的最终文件。
