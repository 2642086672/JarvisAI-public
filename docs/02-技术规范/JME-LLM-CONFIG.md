# 服务端模型整理：配置说明

## 现状

「用默认模型整理」现在由 **JME 服务端**执行，手机只请求结果。

- 接口：`GET /api/v1/memories/overview?enrich=true`
- 不带 `enrich` 时永远不调用模型（零费用）
- 服务端未配置模型时，接口仍返回正常汇总，只是 `ai_enhanced=false`

当前实测：`JME_LLM_BASE_URL` 为空 → 服务端未配置模型 → 按钮提示「服务端未启用模型整理」。

## 需要设置的环境变量

在启动 JME 服务的那个终端里设置（PowerShell）：

```powershell
$env:JME_LLM_PROVIDER='openai_compatible'
$env:JME_LLM_BASE_URL='https://api.deepseek.com'
$env:JME_LLM_API_KEY='sk-你的Key'
$env:JME_LLM_MODEL='deepseek-chat'
$env:JME_LLM_TIMEOUT='60'
$env:JME_LLM_MAX_TOKENS='1200'
```

然后重启服务：

```powershell
cd D:\JarvisAI\jme
$env:JME_ALLOW_REMOTE='1'
$env:JME_CORS_ORIGINS='*'
.\.venv\Scripts\python.exe -m app.main
```

## 验证

```powershell
cd D:\JarvisAI
python deliverables\analysis\tools\_overview_enrich_check.py
```

看到 `ai_enhanced= True` 和 `ai_model= deepseek-chat` 即为成功。

## 重要说明

**不需要**设置 `JME_P1_GOVERNANCE_ENABLED`。模型整理只影响汇总的显示文本，
不改变任何记忆状态、不写数据库、不触发 JMR。

## 支持的供应商

任何 OpenAI 兼容接口都可以：

| 供应商 | BASE_URL | MODEL |
|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| 智谱 | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash` |
| 本地 Ollama | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` |

本地 Ollama 不需要 API Key，把 `JME_LLM_API_KEY` 留空即可。

## 安全边界

即使模型配好了，以下限制仍然生效：

1. 模型只能看到**已通过敏感规则过滤**的摘录
2. 返回的 `memory_id` 必须存在于对应分类，否则该分类被丢弃
3. 摘要中不得出现摘录里没有的数字串，否则该分类被丢弃
4. 摘要长度上限 220 字
5. 模型失败 / 超时 / 返回非 JSON → 静默退回确定性摘要
6. API Token 在构造提示词前会先被脱敏替换
