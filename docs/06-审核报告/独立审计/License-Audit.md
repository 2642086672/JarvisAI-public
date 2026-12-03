# JarvisAI 2.0 — 7 个 GitHub 项目许可证与商业化审查

- 审查角色：license-auditor（Agent D）
- 审查日期：2026-11-12（本机 UTC+8 16:48–17:1x，对应 UTC 08:48–09:1x）
- 任务性质：只读研究。未修改 D:/JarvisAI 下任何生产代码、数据库、环境变量、Git 状态。本文件是唯一写入产物。
- 结论范围：仅基于当次可取证到的仓库内容，不推测项目功能、不推测未取到的条款、不编造许可证类型。

## 0. 取证通道与限制（影响证据强度，先说明）

| 通道 | 状态 | 用途 |
|---|---|---|
| `api.github.com`（本机 curl） | 前 4 个仓库成功；随后触发未认证限流：`core limit 60 remaining 0`，`reset 1794476813` = 2026-11-12 09:46:53 UTC，共享出口 IP 183.147.245.253，无 `GITHUB_TOKEN`/`GH_TOKEN` | repo 元信息、`/license`、`/contents/`、`/tags`、`/releases/latest` |
| `raw.githubusercontent.com` | 连接超时（任务方已标注不要用） | 未使用 |
| `git clone` / `git ls-remote`（github.com） | 7 个浅克隆中仅 `getzep/graphiti` 成功；其余 `.err` 为 `502 CONNECT tunnel failed` / `schannel handshake failed` / `timeout`。`git ls-remote` 对 nod、awesome 成功，对 openclaw HEAD 失败 | 本地文件、HEAD SHA、tag 列表 |
| `cdn.jsdelivr.net/gh/<r>@<ref>/<path>` | HTTP 200，稳定 | 读取 LICENSE、NOTICE、TERMS、pyproject.toml、package.json、README 及第三方声明全文（GitHub 内容的 CDN 镜像） |
| `data.jsdelivr.com/v1/package/gh/<r>@<ref>` | HTTP 200 | 完整递归文件树，用于判定根目录有无 LICENSE、是否存在 vendor/、.gitmodules、第三方许可证文件 |
| `WebFetch` 访问 `api.github.com` | 走服务端出口，不受本机限流，返回完整 JSON | 补齐 openclaw / nod / awesome 的官方 repo 元信息、`/license`、`/contents/`、`/tags`、`/releases/latest`、`/commits/main` |
| `codeload.github.com` tarball | HTTP 200 但 25s 超时未传完 | 仅作可达性验证，未用于取证 |
| `api.github.com`（**阶段二 · `gh` 认证**） | 本机 `gh` 登录后 `TOKEN="$(gh auth token)"`，curl 加 `-H "Authorization: Bearer $TOKEN"`；`/rate_limit` = `limit 5000 / used 50 / remaining 4950`；token 仅在 shell 变量流转，未打印/未写文件/未进报告 | 7 仓库元信息、`/license`、`/git/trees/main?recursive=1`、`/contents/<path>?ref=main`、`/commits/main`、`/releases/latest`、`/tags` 的精确复核；见 §10 |

原始响应缓存在 `/tmp/license-audit/`（`*.json` 为 API 响应，`files/` 为解码后的文件正文，`tree/` 为文件树）。本报告中所有 `[源码证据]` 均给出仓库 URL + 文件路径 + 短原文摘录；CDN 镜像仅用于读取，引用时仍写仓库原生 URL。阶段二认证 API 的原始响应与 base64 解码正文缓存在 `/tmp/license-audit/auth/`（`contents/` 为解码文件）。

**证据标注规则**：`[源码证据]` = LICENSE / NOTICE / 清单文件 / 文件树等仓库内文件，附 URL+路径+摘录；`[项目文档]` = README / TERMS / CLA / CONTRIBUTING 等说明性文档；`[未验证]` = 本次无法取证，明确留白，不推测补齐。

---

## 1. 仓库版本基线（当时核实值）

| 项目 | 默认分支 | 最新 tag | 最新 release | commit SHA（核实到的） | pushed_at (UTC) |
|---|---|---|---|---|---|
| getzep/graphiti | `main` | `v0.31.2` | `v0.31.2`（2026-10-20） | `d72407dcedac911e1be9fc15b55e8c05a3efcc36`（v0.31.2 tag） | 2026-11-11T01:25:29Z |
| topoteretes/cognee | `main` | `v1.6.7` | `v1.6.7`（2026-11-06） | `eaa33be5c58cd14584e64e3e0ed2e1479472ee09`（v1.6.7 tag） | 2026-11-12T08:45:34Z |
| letta-ai/letta | `main` | `0.16.8` | `v0.16.8`（2026-05-14） | `1131535716e8a31c9a437f8695e25ac98f203a24`（0.16.8 tag） | 2026-10-18T22:28:04Z |
| langchain-ai/langmem | `main` | 无 tag（`/tags` 为空数组，jsDelivr `versions: []`） | 未取得（本机 `/releases/latest` 被限流） | 未取得 | 2026-11-03T15:25:34Z |
| openclaw/openclaw | `main` | `v2026.11.5-beta.2`（`c0f42f648144b25b8945b9c56329eb13eb6d7754`） | `v2026.11.3`（`openclaw 2026.11.3`, 2026-11-10, target `main`） | `193053576b0ab52244a66129bab6f87b923b116e`（main HEAD, committer 2026-11-12T06:54:04Z） | 2026-11-12T08:17:46Z |
| n8n-io/nod | `main` | 大量 `runtime-darwin-arm64-*` 构建产物 tag；语义化版本见 release | `nod-v0.6.2`（`Nod v0.6.2`, 2026-11-11, target_commitish `d4d07af6a14cf3a2716490d0509b680b6a2bcfa1`） | `f4fe0e31742599a05ff67a6f99cdd75953cabefc`（HEAD = refs/heads/main） | 2026-11-12T01:38:38Z |
| LowEntropyAI/awesome-proactive-agent | `main` | 无 tag（`/tags` 返回空数组） | 无 | `915ef8bd70d0d039d5c84ce3fe860e409beb1b10`（HEAD = refs/heads/main） | 2026-11-06T15:08:41Z |

证据：`api.github.com/repos/<r>`、`/tags?per_page=10`、`/releases/latest`、`/commits/main`；`git ls-remote`；`data.jsdelivr.com/v1/package/gh/<r>`。`[源码证据]`/`[项目文档]`。本表为阶段一（受限通道）当时核实值；阶段二 `gh` 认证 API 复核后的最终版本基线（含各仓库 main HEAD SHA）见 §10.6，以 §10 为准。
补充：openclaw `package.json:3` `version = 2026.11.3`；nod `package.json` `version: 0.1.0`（与 release 号不同）；awesome `package.json:2-3` `name: lowentropy-proactive-atlas, version: 1.0.0`；langmem `pyproject.toml` `version = "0.0.30"`。

---

## 2. 许可证对照表（7 行 × 关键列）

每格给出结论 + 证据来源（URL 或 `文件路径:行号`）+ 证据类型标记。

| # | 项目 | ① LICENSE / SPDX | ② 商用 / ③ 修改 / ④ 再分发 | ⑤ 衍生义务 / ⑥ 版权与 NOTICE | ⑦ 第三方依赖与 copyleft 风险 | ⑧ 附加限制 / 专利 | ⑨ 商标 | ⑩ vendored / 来源不明 |
|---|---|---|---|---|---|---|---|---|
| 1 | getzep/graphiti | `LICENSE` = Apache License 2.0，SPDX `Apache-2.0`；`pyproject.toml:11 license = "Apache-2.0"`。`[源码证据]` `github.com/getzep/graphiti/blob/main/LICENSE`：「Apache License / Version 2.0, January 2004」 | ②③④ 允许：§2 授予 reproduce / prepare Derivative Works / sublicense / distribute 的永久、全球、免版税许可；§4 允许「with or without modifications」「in Source or Object form」。`[源码证据]` `LICENSE §2, §4` | ⑤⑥ §4(a)-(d)：随附 LICENSE 副本、修改文件加显著变更声明、保留源码中的版权/专利/商标/归属声明；若含 NOTICE 文件须保留其中归属。根目录**无 NOTICE.md**（文件树 27 项）。`[源码证据]` `LICENSE §4`, `github.com/getzep/graphiti/blob/main/` 文件树 | `pyproject.toml:13-21` dependencies = pydantic / neo4j / openai / tenacity / numpy / python-dotenv / posthog / certifi；可选 anthropic / groq / google-genai / kuzu / falkordb / falkordblite / voyageai / gliner2 / boto3 / opensearch-py / sentence-transformers / langchain-aws（`pyproject.toml:36-45`）。仓库内**无逐包许可证清单**；未见 GPL/AGPL/SSPL/Commons Clause/Elastic/BSL 命名的依赖 `[未验证]` | Apache-2.0 §3 明示专利授权 + **专利报复终止**：「If You institute patent litigation … any patent licenses granted to You … shall terminate」。另有 `Zep-CLA.md`（贡献者 CLA）含「Grant of Patent License」及诉讼终止条款 `[项目文档]`。未见 Commons Clause / Elastic / BSL / SSPL 类限制 `[源码证据]` | §6 不授予商标：「This License does not grant permission to use the trade names, trademarks … of the Licensor」；Zep / Graphiti 名称与 logo 未授权 `[源码证据]` `LICENSE §6` | 文件树无 `.gitmodules`、无 `vendor/`；`signatures/version1/cla.json` + `Zep-CLA.md` 为 CLA 签名记录。`Zep-CLA.md` 要求贡献者声明「complete details of any third-party license or other restriction」`[项目文档]`。逐文件来源 `[未验证]` |
| 2 | topoteretes/cognee | `LICENSE` = Apache-2.0；`pyproject.toml:12 license = "Apache-2.0"`、`:16 "License :: OSI Approved :: Apache Software License"`。`[源码证据]` `github.com/topoteretes/cognee/blob/main/LICENSE`：「Apache License / Version 2.0」 | ②③④ 允许，同 Apache-2.0 §2/§4 `[源码证据]` `LICENSE §2, §4` | ⑤⑥ **`NOTICE.md:1-4`**：「topoteretes - cognee / Copyright © 2024 Topoteretes UG. (haftungsbeschränkt), Schonehauser Allee 163, Berlin. / This project includes software developed at Topoteretes UG.」——§4(d) 要求衍生作品分发时保留该归属。`NOTICE.md:6-10` 是空的第三方来源占位注释。`[源码证据]` `github.com/topoteretes/cognee/blob/main/NOTICE.md:1-4` | `pyproject.toml:22-140` 主依赖 + `:142-294` 大量 optional（lancedb / pylance / enola-cli / dlt / docling / fastembed / llama-cpp-python / baml-py / gliner2 / unstructured / transformers / tavily-python / llama-index-core 等）。`licenses/README.md:1-4` 有正文（「# Third party licenses … Details … in [NOTICE](/NOTICE.md)」，229 字节，认证 API 复核），但 `licenses/` 内无实际第三方许可证文件；`NOTICE.md:6-10` 第三方栏仍为空占位 `[源码证据]`。项目自带 `scripts/check_license_compatibility.py` 检测依赖强 copyleft（见 §10.3）`[源码证据]`。逐包许可证 `[未验证]` | Apache-2.0 §3 专利授权 + 专利报复终止 `[源码证据]` `LICENSE §3`。无 Commons Clause/Elastic/BSL/SSPL 类附加条款 `[源码证据]`。另有 `DCO.md`（Developer Certificate of Origin）`[项目文档]` | §6 不授予商标；Topoteretes / cognee 名称未授权 `[源码证据]` `LICENSE §6` | 文件树无 `.gitmodules`、无 `vendor/`；`NOTICE.md` 第三方来源栏为空占位。`CONTRIBUTORS.md` / `DCO.md` 为贡献治理文件。逐文件来源 `[未验证]` |
| 3 | letta-ai/letta | `LICENSE` = Apache-2.0；`pyproject.toml@0.16.8` `license = {text = "Apache License"}`。`[源码证据]` `github.com/letta-ai/letta/blob/main/LICENSE`：「Apache License / Version 2.0」 | ②③④ 允许，同 Apache-2.0 §2/§4 `[源码证据]` `LICENSE §2, §4` | ⑤⑥ §4(a)-(d) 同上；根目录**无 NOTICE 文件**（文件树 40 项）`[源码证据]` 文件树 | `pyproject.toml@0.16.8` dependencies 含 typer / sqlalchemy / pydantic / nltk / llama-index / llama-index-embeddings-openai / anthropic / letta-client / openai / temporalio / mcp / markitdown / tavily-python / mistralai / structlog 等。仓库内**无逐包许可证清单** `[未验证]` | Apache-2.0 §3 专利授权 + 专利报复终止 `[源码证据]`。**`TERMS.md` 是托管服务条款，不是代码许可证**：`TERMS.md:24` 「Letta Materials … property of Letta」，`:26` 「Your use of the Services grants you no right or license to reproduce or otherwise use any Letta … trademarks」，`:32` 责任上限 `$4.20`，含强制仲裁/无集体诉讼、加州法；`:42` 该文档自身源自 Automattic legalmattic，CC Sharealike `[项目文档]`。无 Commons Clause/Elastic/BSL/SSPL 类代码限制 `[源码证据]` | 双重：Apache-2.0 §6 不授予商标；`TERMS.md:24-26` 明确禁止使用 Letta logo/商标（限「Services」范围）`[项目文档]` | 文件树无 `.gitmodules`、无 `vendor/`；有 `package-lock.json` / `poetry.lock` / `project.json` / `CITATION.cff`。逐文件来源 `[未验证]` |
| 4 | langchain-ai/langmem | `LICENSE` = MIT，SPDX `MIT`，Copyright (c) 2025 LangChain；`pyproject.toml` `license = { file = "LICENSE" }`。`[源码证据]` `github.com/langchain-ai/langmem/blob/main/LICENSE:1-2`：「MIT License / Copyright (c) 2025 LangChain」 | ②③④ 全部允许：`LICENSE:3-8` 「Permission is hereby granted … to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies」`[源码证据]` | ⑤⑥ **唯一义务** `LICENSE:10-11`：「The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software」；无 NOTICE 文件（文件树 13 项）`[源码证据]` | `pyproject.toml` dependencies = langchain / langchain-core / langchain-openai / trustcall / langgraph / langchain-anthropic / langsmith / langgraph-checkpoint；dev/docs 组含 pytest / mkdocs-material / ruff 等。仓库内无逐包许可证清单 `[未验证]` | MIT **无明示专利授权条款**，也无专利报复条款（`LICENSE` 全文仅 1066 字节，无 §3 类文字）`[源码证据]`。无 Commons Clause/Elastic/BSL/SSPL 类限制 `[源码证据]` | `LICENSE` 未涉及商标；仓库内无独立商标政策文件 `[未验证]`（LangChain 品牌不在 MIT 授权客体范围内） | 文件树无 `.gitmodules`、无 `vendor/`、无 NOTICE、无 licenses/ 目录 `[源码证据]` 文件树 |
| 5 | openclaw/openclaw | `LICENSE` = MIT，SPDX `MIT`，`Copyright (c) 2026 OpenClaw Foundation`；`package.json` `license: MIT`；README `## License` 段 `README.md:329-331`：「[MIT](LICENSE) © OpenClaw Foundation. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for incorporated or adapted code.」`[源码证据]` `github.com/openclaw/openclaw/blob/main/LICENSE:1-3` + `[项目文档]` `README.md:331` | ②③④ 全部允许（MIT 标准授权文字）`[源码证据]` `LICENSE:5-9` | ⑤⑥ MIT 义务：所有副本/实质部分保留版权声明与许可声明 `LICENSE:11-12` `[源码证据]`。**额外**：`THIRD_PARTY_NOTICES.md:1-4`「records third-party notices for code or substantial implementation portions incorporated into OpenClaw source, beyond normal package-manager dependency metadata」，分发时应随附 `[项目文档]` | `package.json` dependencies 76 项、devDependencies 58 项（含 @anthropic-ai/sdk、@modelcontextprotocol/*、@openclaw/* workspace 包、@earendil-works/pi-tui 等）；依赖名中**未见** GPL/AGPL/SSPL/Commons Clause/Elastic/BSL 字样，但逐包许可证 `[未验证]`。已核实并入代码的第三方：`THIRD_PARTY_NOTICES.md` SQLite = Public domain（`:13`）、Pi/pi-mono = MIT（`:25`, Mario Zechner）、GitHub Octicons = MIT（`:55`, GitHub Inc.）、Hermes Agent = MIT（`:88`, Nous Research，`:87` `packages/agent-core/src/repetition-guard.ts` 改编自 `repetition_guard.py`）`[项目文档]` | MIT 无明示专利授权/报复条款 `[源码证据]`。`README.md:20`：「OpenClaw is stewarded by the OpenClaw Foundation, an independent 501(c)(3) … has no paid tier, hosted service, or token」；`:110` 说明基金会雇佣核心团队并签署 release `[项目文档]`。未见 Commons Clause/Elastic/BSL/SSPL 类限制 `[源码证据]` | MIT 不授予商标；README 全篇未见独立商标使用政策 `[未验证]`；「OpenClaw」名称/龙虾标识与 OpenClaw Foundation 关联 `[项目文档]` `README.md:20` | **存在 vendored 代码**：文件树根目录含 `vendor/`、`Swabble/`、`patches/`、`skills/`。已取到 `skills/skill-creator/license.txt` = Apache-2.0、`apps/macos/Sources/OpenClaw/Resources/DeviceModels/LICENSE.apple-device-identifiers.txt` = MIT (Kyle Seongwoo Jun)，`apps/macos/.../DeviceModels/NOTICE.md`；`vendor/a2ui/LICENSE` 返回 404、`Swabble/LICENSE` 因包体 >50MB 被 CDN 拒（403）`[源码证据]` 文件树 + `[未验证]`。`THIRD_PARTY_NOTICES.md` 经认证 API `git/trees/main` 确认位于 main 根目录（100 条目，truncated False）；早前 jsDelivr 快照（59 条目）未列出属缓存快照滞后，非文件缺失 `[源码证据]`。无 `.gitmodules` `[源码证据]` |
| 6 | n8n-io/nod | `LICENSE` = Apache-2.0（尾部 `Copyright 2026 n8n GmbH`）；`package.json` `license: "Apache-2.0"`；`README.md:27` badge「License: Apache 2.0」。`[源码证据]` `github.com/n8n-io/nod/blob/main/LICENSE`（「Apache License / Version 2.0」）+ `package.json` + `[项目文档]` `README.md:27` | ②③④ 允许，同 Apache-2.0 §2/§4 `[源码证据]` `LICENSE §2, §4` | ⑤⑥ §4(a)-(d) 同上。**`NOTICE:1-9`** 除版权行外明确声明 GPL 组件（见⑦），衍生作品分发须按 §4(d) 保留 `NOTICE` 中归属 `[源码证据]` `github.com/n8n-io/nod/blob/main/NOTICE:2,6-8` | **最高风险**：`NOTICE:6-8`「The local phoneme processor includes Spellophone and eSpeak NG under GPL-3.0-or-later. Its source file src/providers/local-speech/phonemizer-worker.ts is distributed under GPL-3.0-or-later」；`desktop/licenses/speech.md:3`「This processor is distributed under GPL-3.0-or-later; the application's root Apache-2.0 license does not replace the licenses of its third-party components.」，`:5` 要求按 `GPL-3.0.txt` 条款复制/修改/再分发，`:7` 附对应源码 tar.gz，`:17` Transformers.js/ONNX Runtime (Apache-2.0 + MIT)、Kokoro (Apache-2.0)、Whisper (MIT)、vozz (Apache-2.0)，`:19` 法语 `ff_siwis` 声音源自 SIWIS 数据集 = **CC BY 4.0** 署名义务。`[源码证据]` 上述路径。另有 `public/fonts/Geist-OFL.txt` = **SIL OFL 1.1**、`public/logos/models/LICENSE-LOBEHUB.txt` / `LICENSE-OPENCODE.txt` = MIT、`public/logos/SOURCES.md`（`composio.svg`「No separate permissive artwork license was supplied」）、`public/logos/models/NOTICE.txt:55-58` Radius 资产「not covered by either bundled MIT license」+「Provider names and trademarks remain with their respective owners」`[源码证据]`。`package.json` 含 `@spelling-creator/spellophone: 0.2.1`（对应 GPL 组件）。其余逐包许可证 `[未验证]` | Apache-2.0 §3 专利授权 + 专利报复终止 `[源码证据]` `LICENSE §3`。**GPL-3.0-or-later 的 copyleft 义务是实质性商业限制**：`speech.md:3` 明确根 Apache-2.0 不覆盖第三方组件许可证 `[源码证据]`。无 Commons Clause/Elastic/BSL/SSPL 类文字 `[源码证据]` | Apache-2.0 §6 不授予商标；`README.md:285`「Copyright 2026 n8n GmbH · Apache License 2.0 · Notice / Bundled third-party assets keep their own terms」；`public/logos/SOURCES.md`「This mark identifies the provider; it remains the property of its owner and does not imply endorsement」；`models/NOTICE.txt:58` 商标保留 `[项目文档]`/`[源码证据]` | 存在第三方资产与 vendored 运行时组件：`desktop/licenses/`、`public/fonts/`、`public/logos/`（含许可证不明的 `radius.svg` 与 `composio.svg`）、`patches/`。`desktop/licenses/speech.md:17` 自述「This notice is limited to the local speech feature and is not a complete inventory of the application」`[源码证据]`。文件树无 `.gitmodules` `[源码证据]` |
| 7 | LowEntropyAI/awesome-proactive-agent | **无许可证**：`api.github.com/repos/LowEntropyAI/awesome-proactive-agent` → `"license": null`；`/license` → `404 {"message":"Not Found","status":"404"}`；根目录 `/contents/` 与 jsDelivr 文件树（19 项）均**无** LICENSE / LICENSE.md / LICENSE.txt / COPYING / NOTICE / LICENSE-MIT / LICENSE-APACHE；对这 7 个文件名请求 CDN 全部 404；`package.json` 无 `license` 字段；`README.md`（184391 字节）与 `CONTRIBUTING.md` 全文无 license/copyright/CC 声明。`[源码证据]` `api.github.com/repos/LowEntropyAI/awesome-proactive-agent/license` + `github.com/LowEntropyAI/awesome-proactive-agent/tree/main` 根目录列表 + `package.json:1-16` + `[项目文档]` `README.md`/`CONTRIBUTING.md` | ②③④ **均无授权**（详见第 5 节）`[源码证据]`（无授权文件这一事实） | ⑤⑥ 无许可证 ⇒ 无「衍生作品」授权框架，也不存在可依循的 NOTICE 保留规则；唯一许可证文件 `assets/LUCIDE-LICENSE.txt` = **ISC License**（Copyright (c) 2026 Lucide Icons and Contributors），并注明部分图标源自 Feather (MIT, Cole Bemis)——**仅覆盖第三方图标资产，不是项目许可证** `[源码证据]` `github.com/LowEntropyAI/awesome-proactive-agent/blob/main/assets/LUCIDE-LICENSE.txt:1-3,16-18` | `package.json:11-14` dependencies = `marked 16.4.1`、`sanitize-html 2.18.0`；仓库内无逐包许可证清单 `[未验证]`。内容为文献清单（README/PROJECTS.md/BENCHMARKS.md/RESEARCH_MAP.md/STREAMING.md/papers/）与 `website/` 站点源码 `[源码证据]` 文件树 | 无专利授权、无专利报复、无附加商业条款可依循 `[源码证据]` | 无商标授权；`website/assets/brands/` 含 `openclaw.png`、`openclaw.clear.png`、`claude-duet.png`、`claude-duet.clear.png` 等**第三方品牌标识** `[源码证据]` 文件树（商标权归属 `[未验证]`） | 无 `.gitmodules`、无 `vendor/`；但 `website/assets/brands/` 与 `website/assets/figures/` 含大量第三方品牌图与论文配图，来源与授权状态未逐一声明 `[源码证据]` 文件树 + `[未验证]` |

---

## 3. 逐项目 10 项详细审查

### 3.1 getzep/graphiti — Apache-2.0
① `[源码证据]` `github.com/getzep/graphiti/blob/main/LICENSE`：「Apache License / Version 2.0, January 2004」；`pyproject.toml:11` `license = "Apache-2.0"`；API `/license` spdx_id `Apache-2.0`。
② `[源码证据]` `LICENSE §2`：perpetual / worldwide / non-exclusive / no-charge / royalty-free / irrevocable 版权许可，无「non-commercial」「field of use」限制。
③ `[源码证据]` `LICENSE §2` 明列「prepare Derivative Works of」。
④ `[源码证据]` `LICENSE §4`：「You may reproduce and distribute copies of the Work or Derivative Works thereof in any medium, with or without modifications, and in Source or Object form」。
⑤ `[源码证据]` `LICENSE §4(a)-(d)`：附 LICENSE 副本；(b) 修改文件加 prominent notices；(c) 保留版权/专利/商标/归属声明；(d) 若有 NOTICE 文件须保留其归属。§4 末段允许为自己的修改附加不同条款，但整体须符合 Apache-2.0。
⑥ `[源码证据]` 根目录文件树 27 项，**无 NOTICE.md**；`LICENSE` 尾部 APPENDIX 提供 boilerplate。需在源码分发中保留既有版权头（本次未逐文件扫描 `[未验证]`）。`Zep-CLA.md` 是贡献者协议而非面向下游的 NOTICE `[项目文档]`。
⑦ `[源码证据]` `pyproject.toml:13-21` 主依赖（pydantic≥2.11.5、neo4j≥5.26.0、openai≥1.91.0、tenacity≥9.0.0、numpy、python-dotenv、posthog≥3.0.0、certifi≥2026.10.19）；`:36-45` 可选（anthropic、groq、google-genai、kuzu、falkordb、falkordblite+redis、voyageai、gliner2、boto3+opensearch-py、sentence-transformers、langchain-aws）。仓库内**无 NOTICE / LICENSES / 第三方许可证清单**；逐包许可证 `[未验证]`。**阶段二新增**：`posthog>=3.0.0`（`pyproject.toml:20`）是硬依赖，`graphiti_core/telemetry/telemetry.py` 默认启用遥测；`Zep-CLA.md` 全文已读，两者对商业分发的影响见 §10.1 / §10.2 `[源码证据]`。
⑧ `[源码证据]` `LICENSE §3` 明示专利授权 + 专利报复终止（提起专利诉讼即终止授权）。`[项目文档]` `Zep-CLA.md`：「Grant of Patent License」+「If any entity institutes patent litigation … any patent licenses … shall terminate」，并要求贡献者披露第三方许可限制。未发现 Commons Clause / Elastic License / BSL / SSPL 类附加商业限制 `[源码证据]`。
⑨ `[源码证据]` `LICENSE §6`：不授予 Licensor 的商号、商标、服务标记、产品名；Zep/Graphiti 品牌不在授权内。
⑩ `[源码证据]` 文件树无 `.gitmodules`、无 `vendor/`；`signatures/version1/cla.json`、`Zep-CLA.md`、`.github/workflows/cla.yml` 为 CLA 流程产物。逐文件代码来源 `[未验证]`。

### 3.2 topoteretes/cognee — Apache-2.0
① `[源码证据]` `github.com/topoteretes/cognee/blob/main/LICENSE`；`pyproject.toml:12` `license = "Apache-2.0"`、`:16` classifier。
②③④ `[源码证据]` `LICENSE §2, §4`（同 3.1）。
⑤ `[源码证据]` `LICENSE §4(d)` 触发条件成立——仓库含 `NOTICE.md`；衍生作品分发须在 NOTICE 文件、源码/文档、或展示界面之一保留其中归属。
⑥ `[源码证据]` `github.com/topoteretes/cognee/blob/main/NOTICE.md:1-4`：「topoteretes - cognee / Copyright © 2024 Topoteretes UG. (haftungsbeschränkt), Schonehauser Allee 163, Berlin. / This project includes software developed at Topoteretes UG. (https://www.cognee.ai/).」；`:6-10` 为 HTML 注释形式的空第三方来源占位。
⑦ `[源码证据]` `pyproject.toml:22-140` 主依赖（openai、pydantic、numpy、sqlalchemy、aiosqlite、huggingface-hub、tokenizers、tiktoken、litellm、aiohttp、lancedb、pylance、fastapi、fastembed、onnxruntime、networkx、gunicorn、pandas、dlt、enola-cli 等）+ `:142-294` 可选组（scraping/neo4j/postgres/turso/langchain/llama-index/huggingface/docling/llama-cpp/gliner/rapidocr 等）。`[源码证据]` `licenses/README.md:1-4` 正文为「# Third party licenses / This folder contains the licenses of third-party open-source software that has been redistributed in this project. Details of included files and modifications can be found in [NOTICE](/NOTICE.md).」（229 字节 CRLF，认证 API 复核），但 `licenses/` 内无实际许可证文件、`NOTICE.md:6-10` 仍为空占位。**阶段二新增**：`scripts/check_license_compatibility.py`（341 行）与 `cognee/tests/unit/ci/test_license_compatibility.py` 对依赖做 GPL/AGPL 强 copyleft 检测，见 §10.3 `[源码证据]`；逐包许可证 `[未验证]`。
⑧ `[源码证据]` `LICENSE §3` 专利授权 + 专利报复终止。`[项目文档]` `DCO.md` / `CONTRIBUTORS.md` 为贡献治理。无 Commons Clause/Elastic/BSL/SSPL 类限制 `[源码证据]`。
⑨ `[源码证据]` `LICENSE §6`；Topoteretes / cognee 品牌未授权。
⑩ `[源码证据]` 认证 API 全量文件树（6152 路径，truncated False）无 `.gitmodules`、无 `vendor/`；`licenses/README.md` 有正文但目录内无实际许可证文件；`NOTICE.md` 第三方来源占位未填。**阶段二新增**：`cognee-connectors/` 下 13 个 `LICENSE`（core + 12 connector）为同一 blob `fd57f68790eb9919fc622902caf31f831f9c4e8f`、11344 字节 Apache-2.0 全文，type 为 `blob`/`tree` 非 gitlink，见 §10.3 `[源码证据]`。逐文件来源 `[未验证]`。

### 3.3 letta-ai/letta — Apache-2.0（代码）/ TERMS.md（服务，非代码许可证）
① `[源码证据]` `github.com/letta-ai/letta/blob/main/LICENSE`（Apache License 2.0）；`pyproject.toml@0.16.8` `license = {text = "Apache License"}`。**阶段二复核**：main 分支仅 15 路径 / 10 根条目、全为文档，无 pyproject.toml 与 letta/ 源码；V1 已退役，当前活跃实现在 `letta-ai/letta-code`（同为 Apache-2.0）。许可证与依赖审查须以 tag `0.16.8` 为准，见 §10.4 `[源码证据]`。
②③④ `[源码证据]` `LICENSE §2, §4`。
⑤⑥ `[源码证据]` `LICENSE §4(a)-(d)`；根目录文件树 40 项**无 NOTICE 文件**。
⑦ `[源码证据]` `pyproject.toml@0.16.8` dependencies（typer、questionary、sqlalchemy[asyncio]、pydantic、nltk、alembic、grpcio、llama-index、llama-index-embeddings-openai、anthropic、letta-client、openai[realtime]、opentelemetry-*、temporalio、mcp[cli]、exa-py、tavily-python、mistralai、markitdown、matplotlib 等）。仓库内无逐包许可证清单 `[未验证]`。
⑧ `[源码证据]` `LICENSE §3` 专利授权 + 专利报复终止。`[项目文档]` `github.com/letta-ai/letta/blob/main/TERMS.md` 是「Terms of Service」，`:1` 自述「This is a binding contract … between you and the developers of Letta and associated services」，适用对象是「sites, apps, products, or services」；`:24` Letta Materials 归属，`:26` 商标禁用，`:32` 责任上限 `$4.20`，含仲裁、无集体诉讼、加州法，`:42` 文档源自 Automattic legalmattic（CC Sharealike）。**关键区分**：该 TERMS 约束的是使用 Letta 托管服务，不改写 Apache-2.0 对源代码的授权；自建/分发代码不受其仲裁与责任上限条款约束，但品牌使用受限 `[项目文档]`。未发现 Commons Clause/Elastic/BSL/SSPL 类代码限制 `[源码证据]`。
⑨ `[项目文档]` `TERMS.md:24-26`：「Your use of the Services grants you no right or license to reproduce or otherwise use any Letta … trademarks」；`[源码证据]` `LICENSE §6` 同样不授予商标。
⑩ `[源码证据]` 文件树无 `.gitmodules`、无 `vendor/`；有 `package-lock.json`、`poetry.lock`、`project.json`、`CITATION.cff`、`PRIVACY.md`。逐文件来源 `[未验证]`。

### 3.4 langchain-ai/langmem — MIT
① `[源码证据]` `github.com/langchain-ai/langmem/blob/main/LICENSE:1-2`：「MIT License / Copyright (c) 2025 LangChain」；`pyproject.toml` `license = { file = "LICENSE" }`；API spdx_id `MIT`。
②③ `[源码证据]` `LICENSE:3-8`：「to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies」。
④ `[源码证据]` 同上（publish / distribute / sublicense 明列）。
⑤ `[源码证据]` `LICENSE:10-11` 唯一条件：版权声明与许可声明须包含在所有副本或实质部分；`LICENSE:13-20` 为 AS IS 免责。无 copyleft、无源码开放义务。
⑥ `[源码证据]` 无 NOTICE 文件（文件树 13 项）；版权声明主体为 LangChain。
⑦ `[源码证据]` `pyproject.toml` dependencies = langchain≥0.3.15、langchain-core≥0.3.46、langchain-openai≥0.3.1、trustcall≥0.0.39、langgraph≥0.6.0,<2、langchain-anthropic≥0.3.3、langsmith≥0.3.8、langgraph-checkpoint≥2.0.12；dev/docs 组含 pytest、mkdocs-material、ruff 等。仓库内无逐包许可证清单 `[未验证]`。
⑧ `[源码证据]` `LICENSE` 全文（1066 字节）无专利授权条款、无专利报复条款、无附加商业限制。MIT 是否隐含专利授权在司法上有争议，本次**未取证到任何明示专利条款** `[未验证]`。
⑨ `[未验证]` 仓库内无商标政策文件；LangChain 品牌不在 MIT 授权客体范围内。
⑩ `[源码证据]` 文件树 13 项，无 `.gitmodules`、无 `vendor/`、无 `licenses/`、无 NOTICE。

### 3.5 openclaw/openclaw — MIT（含多来源 vendored 代码）
① `[源码证据]` `github.com/openclaw/openclaw/blob/main/LICENSE:1-3`：「MIT License / Copyright (c) 2026 OpenClaw Foundation」；`package.json` `license: MIT`；`README.md:14` MIT badge；`README.md:329-331` `## License` 段 `[项目文档]`。
②③④ `[源码证据]` `LICENSE:5-9` MIT 标准授权（use / copy / modify / merge / publish / distribute / sublicense / sell）。
⑤⑥ `[源码证据]` `LICENSE:11-12` 保留版权与许可声明。`[项目文档]` `THIRD_PARTY_NOTICES.md:1-4` 额外记录「code or substantial implementation portions incorporated into OpenClaw source, beyond normal package-manager dependency metadata」，分发修改版应随附这些第三方 MIT/公共领域声明。
⑦ `[源码证据]` `package.json` dependencies 76 项（含 @agentclientprotocol/sdk、@anthropic-ai/sdk、@modelcontextprotocol/*、@openclaw/ai workspace:*、@earendil-works/pi-tui、sqlite-vec 等）、devDependencies 58 项；依赖名中未见 GPL/AGPL/SSPL/Commons Clause/Elastic/BSL 字样，但逐包许可证 `[未验证]`。`[项目文档]` `THIRD_PARTY_NOTICES.md` 已核实的并入代码：`:13` SQLite = Public domain；`:25` Pi/pi-mono = MIT (Mario Zechner)；`:55` GitHub Octicons = MIT (GitHub Inc.)；`:88` Hermes Agent = MIT (Nous Research)，`:86-87` 来源 `hermes-agent/.../repetition_guard.py` → `packages/agent-core/src/repetition-guard.ts`。`[源码证据]` `skills/skill-creator/license.txt` = Apache-2.0；`apps/macos/.../LICENSE.apple-device-identifiers.txt` = MIT (2021 Kyle Seongwoo Jun)。
⑧ `[源码证据]` MIT 无明示专利授权/报复条款；`README.md:20,110,124` 说明 OpenClaw Foundation 为独立 501(c)(3)、无付费层/托管服务/代币、由基金会雇佣核心团队并签署 release `[项目文档]`。未见 Commons Clause/Elastic/BSL/SSPL 类限制 `[源码证据]`。
⑨ `[未验证]` 无独立商标政策文件；MIT 不授予商标权；「OpenClaw」与龙虾标识见于 README `[项目文档]`。
⑩ `[源码证据]` 文件树根目录含 `vendor/`、`Swabble/`、`patches/`、`skills/`；法律相关路径 6 个 LICENSE + 1 个 NOTICE.md（`apps/macos/.../DeviceModels/`）。`vendor/a2ui/LICENSE` CDN 404、`Swabble/LICENSE` 403（>50MB 限制）⇒ 这两个目录的许可证 **未核实** `[未验证]`。`THIRD_PARTY_NOTICES.md` 经认证 API 非递归 `git/trees/main` 确认在 main 根目录 100 条目中，CDN 版与认证 API 版内容一致；早前 jsDelivr 递归快照（59 条目）未列出属缓存快照滞后 `[源码证据]`。无 `.gitmodules` `[源码证据]`。

### 3.6 n8n-io/nod — Apache-2.0（含 GPL-3.0-or-later 组件）— 最高风险
① `[源码证据]` `github.com/n8n-io/nod/blob/main/LICENSE`（Apache License 2.0，尾部 `Copyright 2026 n8n GmbH`）；`package.json` `license: "Apache-2.0"`；`README.md:27` Apache 2.0 badge `[项目文档]`。
②③④ `[源码证据]` `LICENSE §2, §4`。
⑤⑥ `[源码证据]` `github.com/n8n-io/nod/blob/main/NOTICE:2` 「Copyright 2026 n8n GmbH」；`:6-8` GPL 组件声明；`LICENSE §4(d)` 要求衍生作品保留 NOTICE 中归属。`README.md:285` 声明「Bundled third-party assets keep their own terms」`[项目文档]`。
⑦ **重点** `[源码证据]`：
- `NOTICE:6-8`：「The local phoneme processor includes Spellophone and eSpeak NG under GPL-3.0-or-later. Its source file `src/providers/local-speech/phonemizer-worker.ts` is distributed under GPL-3.0-or-later.」
- `desktop/licenses/speech.md:3`：「This processor is distributed under GPL-3.0-or-later; the application's root Apache-2.0 license does not replace the licenses of its third-party components.」；`:5` 按 `GPL-3.0.txt` 条款复制/修改/再分发；`:7` 附 `spellophone-source.tar.gz`（commit `6d51a872…`）、`espeak-ng-source.tar.gz`（commit `4870adfa…`）、`sources.json` 校验；`:17` 本地推理运行时 Transformers.js/ONNX Runtime (Apache-2.0 + MIT)、Kokoro (Apache-2.0)、Whisper (MIT)、vozz (Apache-2.0)，且自述「not a complete inventory of the application」；`:19` 法语 `ff_siwis` 声音 = SIWIS 数据集 **CC BY 4.0** 署名（Yamagishi/Honnet/Garner/Lazaridis 2017, doi 10.7488/ds/1705）。
- `public/fonts/Geist-OFL.txt:1-3`：**SIL Open Font License 1.1**。
- `public/logos/models/NOTICE.txt:7` OpenCode icons = MIT；`:42` Lobe Icons = MIT；`:55-56` Radius 资产「is not covered by either bundled MIT license」（**许可证不明**）；`:58`「Provider names and trademarks remain with their respective owners」。
- `public/logos/SOURCES.md`：`composio.svg`「No separate permissive artwork license was supplied with this website SVG; the source link and applicable brand terms remain authoritative」。
- `package.json` 含 `@spelling-creator/spellophone: 0.2.1`（对应 GPL 组件）、`@huggingface/transformers`、`pdfjs-dist`、`react` 等；其余逐包许可证 `[未验证]`。
⑧ `[源码证据]` `LICENSE §3` 专利授权 + 专利报复终止；**实质性商业限制来自 GPL-3.0-or-later copyleft**（`speech.md:3`），不是 Commons Clause/Elastic/BSL/SSPL 类（未发现此类文字 `[源码证据]`）。CC BY 4.0 带来署名义务 `[源码证据]` `speech.md:19`。
⑨ `[项目文档]` `README.md:285` 版权与第三方资产声明；`[源码证据]` `public/logos/SOURCES.md` 与 `models/NOTICE.txt:58` 的商标保留；`LICENSE §6` 不授予 n8n 商标。
⑩ `[源码证据]` 文件树含 `desktop/licenses/`、`public/fonts/`、`public/logos/`（含 `LICENSE-LOBEHUB.txt`、`LICENSE-OPENCODE.txt`、`NOTICE.txt`）、`patches/`；`speech.md:17` 自述清单不完整；`radius.svg` 与 `composio.svg` 授权状态不明 `[源码证据]`；无 `.gitmodules` `[源码证据]`。

### 3.7 LowEntropyAI/awesome-proactive-agent — 无许可证（第二高风险）
① `[源码证据]` `api.github.com/repos/LowEntropyAI/awesome-proactive-agent` → `"license": null`；`/license` → `{"message":"Not Found","status":"404"}`；`api.github.com/repos/LowEntropyAI/awesome-proactive-agent/contents/` 根目录返回的条目（.github、.gitignore、CONTRIBUTING.md、PERSONAL_AGENTS.md、README.md、RESEARCH_MAP.md、STREAMING.md、WEBSITE.md、docs、package.json…）与 jsDelivr 完整文件树（19 项）**均无**任何 LICENSE/COPYING/NOTICE 文件；对 `LICENSE`、`LICENSE.md`、`LICENSE.txt`、`COPYING`、`NOTICE`、`LICENSE-MIT`、`LICENSE-APACHE` 七个文件名的 CDN 请求全部 404；`package.json:1-16` 无 `license` 字段；`[项目文档]` `README.md`（184391 字节）与 `CONTRIBUTING.md`（3016 字节）全文无 license/copyright/CC 声明（README 中仅一次「ask permission」为论文摘要用语，非授权声明）。
②③④ **无授权**：不存在授予商用/修改/再分发的文件 `[源码证据]`（由「无 LICENSE 文件」这一事实得出）。
⑤⑥ 无许可证即无可依循的衍生作品条款与 NOTICE 保留规则；`[源码证据]` `github.com/LowEntropyAI/awesome-proactive-agent/blob/main/assets/LUCIDE-LICENSE.txt:1-3` 是「ISC License / Copyright (c) 2026 Lucide Icons and Contributors」，`:16-18` 注明部分图标源自 Feather (MIT)——仅覆盖第三方图标资产。
⑦ `[源码证据]` `package.json:11-14` dependencies = `marked: 16.4.1`、`sanitize-html: 2.18.0`；无逐包许可证清单 `[未验证]`。仓库内容为文献清单（README / PROJECTS.md / BENCHMARKS.md / INFRASTRUCTURE.md / RESEARCH_MAP.md / STREAMING.md / APPLICATIONS.md / papers/）与 `website/` 静态站点 `[源码证据]` 文件树。
⑧ 无专利授权、无专利报复条款可依循 `[源码证据]`（无授权文件）。
⑨ 无商标授权；`[源码证据]` `website/assets/brands/` 含 `openclaw.png`、`openclaw.clear.png`、`claude-duet.png`、`claude-duet.clear.png` 等第三方品牌标识（权利归属 `[未验证]`）。
⑩ `[源码证据]` 文件树无 `.gitmodules`、无 `vendor/`；但 `website/assets/brands/`、`website/assets/figures/`、`website/assets/overviews/` 含大量第三方品牌图与论文配图，未逐一声明来源/授权 `[未验证]`。

---

## 4. 四象限结论表

四种情况严格区分：**A 借鉴设计思想**（不复制受保护表达）、**B 引用公开接口**（调用 API/SDK，不复制实现）、**C 复用源代码**（把源码纳入自有工程，受许可证约束）、**D 商业分发修改版本**（把改后的代码作为商业产品分发，约束最严）。

| 项目 | A 可借鉴设计思想 | B 可引用公开接口 | C 可复用源代码 | D 可商业分发修改版本 |
|---|---|---|---|---|
| getzep/graphiti | ✅ 时序知识图谱/记忆建模思路；边界：只取思想与算法原理，不复制 README/代码表达 `[项目文档]` | ✅ 作为 Python 库 `graphiti-core` 通过公开 API 调用；边界：遵守其 API 契约，不复制实现 `[源码证据]` `pyproject.toml:2-3` | ✅ Apache-2.0 允许；边界：随附 LICENSE、修改文件加变更声明、保留版权/专利/商标声明 `[源码证据]` `LICENSE §4` | ✅ 允许；边界：`LICENSE §3` 专利报复（发起专利诉讼即失权）、§6 商标不授权、`Zep-CLA.md` 贡献者专利条款 `[源码证据]`/`[项目文档]` |
| topoteretes/cognee | ✅ 记忆管线/语义层思路 `[项目文档]` | ✅ `cognee` 公开 Python API；边界：不复制实现 `[源码证据]` `pyproject.toml:2-4` | ✅ Apache-2.0 允许；边界：必须保留 `NOTICE.md:1-4` 的 Topoteretes UG 归属（§4(d)）`[源码证据]` | ✅ 允许；边界：NOTICE 归属、§3 专利报复、§6 商标；`licenses/README.md:1-4` 有正文但 `licenses/` 内无实际清单、依赖树庞大且无逐包清单，项目自带 `check_license_compatibility.py` 运行时检测（§10.3），分发前需运行该脚本并做 SCA `[源码证据]` + `[未验证]` |
| letta-ai/letta | ✅ 有状态 agent / 自编辑记忆思路 `[项目文档]` | ✅ `letta` / `letta-client` 公开 API；边界：若调用 Letta 托管服务则受 `TERMS.md` 约束（仲裁、责任上限 $4.20）`[项目文档]` | ✅ Apache-2.0 允许；边界：§4 声明保留、§3 专利报复 `[源码证据]` | ✅ 允许；边界：**不得使用 Letta 名称/logo**（`TERMS.md:24-26`）、§6 商标、依赖树无逐包清单 `[项目文档]` + `[未验证]` |
| langchain-ai/langmem | ✅ 记忆管理/检索工具设计 `[项目文档]` | ✅ `langmem` 公开 API；边界：不复制实现 `[源码证据]` `pyproject.toml` | ✅ MIT 允许（7 个项目中约束最少）；边界：`LICENSE:10-11` 在所有副本/实质部分保留版权与许可声明 `[源码证据]` | ✅ 允许；边界：保留 MIT 声明；无明示专利授权/商标政策 `[源码证据]` + `[未验证]` |
| openclaw/openclaw | ✅ 本地优先 agent 网关架构思路；`README.md:20` 描述「trusted gateway, untrusted execution, policy enforced by code」`[项目文档]` | ✅ 公开 CLI/MCP/SDK 接口；边界：不复制实现 `[源码证据]` `package.json` dependencies | ⚠️ **有条件**：MIT 主体允许，但 `vendor/`、`Swabble/`、`skills/`、`apps/macos/.../DeviceModels/` 含多来源代码（已核实 MIT / Apache-2.0 / Public domain / ISC），`vendor/a2ui/LICENSE`、`Swabble/LICENSE` 未取到 ⇒ 须逐个清权后再复制 `[源码证据]` + `[未验证]` | ⚠️ **有条件**：保留 MIT 声明 + `THIRD_PARTY_NOTICES.md`（SQLite/Pi/Octicons/Hermes 的归属）+ 各 vendored 子目录许可证；76 个 dependencies 的逐包许可证未核实 `[项目文档]` + `[未验证]` |
| n8n-io/nod | ✅ 个人 agent / 真实网站操作 / 「asks before it acts」设计思路 `[项目文档]` `api.github.com` description | ✅ 公开接口调用；边界：若使用本地语音功能会触及 GPL 组件 `[源码证据]` `NOTICE:6-8` | ⚠️ **有条件**：Apache-2.0 部分可复用；但 `src/providers/local-speech/phonemizer-worker.ts` 及其 Spellophone/eSpeak NG 依赖为 **GPL-3.0-or-later**，`speech.md:3` 明确根 Apache-2.0 不覆盖；须隔离/替换该组件，否则整体衍生作品受 GPL 约束 `[源码证据]` | ❌/⚠️ **仅在剥离 GPL 语音组件、清权全部第三方资产后可行**：还需处理 Geist OFL 1.1、provider logos 自有品牌条款、`radius.svg` 许可证不明、`composio.svg` 无宽松艺术作品许可证、CC BY 4.0 声音署名、NOTICE 归属保留、`LICENSE §3` 专利报复 `[源码证据]` |
| LowEntropyAI/awesome-proactive-agent | ✅ 仅可借鉴「分类维度/研究路线」这类思想，以及**独立核验后**自行整理的事实性书目信息（论文标题、作者、年份、链接）；边界：不含复制表格编排、评注文字 `[项目文档]` | ⚠️ 该仓库是文献清单，无程序 API 可引用；`website/` 为静态站点构建脚本 `[源码证据]` 文件树 | ❌ **不可**：无许可证 = 默认全部权利保留，无复制/修改/分发授权 `[源码证据]`（见第 5 节） | ❌ **不可**：无授权基础；且 `website/assets/brands/` 含第三方品牌标识 `[源码证据]` 文件树 |

---

## 5. 专题：LowEntropyAI/awesome-proactive-agent 无许可证的确认与后果

### 5.1 是否真的没有 LICENSE 文件 —— 已确认，五路交叉验证

1. `[源码证据]` `api.github.com/repos/LowEntropyAI/awesome-proactive-agent` 返回 `"license": null`；`/license` 返回 `{"message":"Not Found","documentation_url":"...","status":"404"}`。
2. `[源码证据]` `api.github.com/repos/LowEntropyAI/awesome-proactive-agent/contents/` 根目录列表：`.github`、`.gitignore`、`CONTRIBUTING.md`、`PERSONAL_AGENTS.md`、`README.md`、`RESEARCH_MAP.md`、`STREAMING.md`、`WEBSITE.md`、`docs`、`package.json`（无 LICENSE 类文件）。
3. `[源码证据]` `data.jsdelivr.com/v1/package/gh/LowEntropyAI/awesome-proactive-agent@main` 完整文件树 19 个根条目：`APPLICATIONS.md`、`BENCHMARKS.md`、`CONTRIBUTING.md`、`INFRASTRUCTURE.md`、`PERSONAL_AGENTS.md`、`PROJECTS.md`、`README.md`、`RESEARCH_MAP.md`、`STREAMING.md`、`WEBSITE.md`、`package.json`、`package-lock.json`、`.gitignore` 及 `assets/`、`docs/`、`papers/`、`scripts/`、`website/`、`.github/`——**无任何项目级许可证文件**；唯一许可证类文件是 `assets/LUCIDE-LICENSE.txt`（第三方图标，ISC）。
4. `[源码证据]` 对 `LICENSE`、`LICENSE.md`、`LICENSE.txt`、`COPYING`、`NOTICE`、`LICENSE-MIT`、`LICENSE-APACHE` 七个常见文件名的 CDN 请求全部返回 404。
5. `[项目文档]` `README.md`（184391 字节，grep 仅命中一次论文摘要里的「ask permission」）与 `CONTRIBUTING.md` 全文无 license / copyright / Creative Commons / all rights reserved 声明；`package.json` 无 `license` 字段。
6. `[源码证据]` 阶段二认证 API `git/trees/main?recursive=1`：全量 **677 个路径、truncated: False**，匹配 license/copying/notice/.gitmodules/vendor 的仅 `assets/LUCIDE-LICENSE.txt` 一项；认证 API `/license` 同样返回 `404 Not Found`，repo 元信息 `license: null`。即**全仓库递归范围内**确无项目级许可证文件。

结论：API 中 `license: null` 与仓库内无 LICENSE 文件一致，不是「GitHub 未识别」的误判。`[源码证据]`

### 5.2 无许可证时的默认法律后果

以下为未授予任何许可时的一般著作权效果，基于上述「无授权文件」这一 `[源码证据]` 事实推导：

- 作品自创作完成即自动受著作权保护，无需登记或标注；未附许可证意味着作者保留全部权利（all rights reserved），他人**未获得**复制、修改、改编、再分发、公开展示、再许可的授权。
- 「公开托管在 GitHub」不等于放弃著作权。GitHub 服务条款要求上传者授予 GitHub 为运营平台所需的有限许可（托管、展示、向其他 GitHub 用户分发），并允许站内查看与 fork；该授权面向平台运营与站内使用，**不构成**对站外第三方商业复用的开放许可证。
- 「没有写禁止商用」也不等于允许商用：缺少授权即无授权，非商业复制同样缺乏权利基础。
- 内容分层：论文标题、作者、年份、venue、arXiv/DOI 链接、分类标签属于**事实信息**，事实本身不产生著作权，可由第三方从原始来源独立核验后自行整理；但 README/PROJECTS 等文件的表格编排、筛选评注、`Why It Matters` / `Proactivity Signal` 等说明文字、`website/` 站点源码、图标与品牌图属于受保护的表达或第三方资产，不能因「事实可自由使用」而整体复制。
- 该仓库自身未提供任何可据以主张「合理使用/默示许可」的授权文件；`assets/LUCIDE-LICENSE.txt` 只覆盖 Lucide/Feather 图标，不覆盖其余内容。`[源码证据]`

### 5.3 该仓库内容能否复制进商业项目

**不能。** `[源码证据]` + `[项目文档]`
- `README.md` / `PROJECTS.md` / `BENCHMARKS.md` / `RESEARCH_MAP.md` / `STREAMING.md` / `APPLICATIONS.md` / `INFRASTRUCTURE.md` / `PERSONAL_AGENTS.md` / `papers/**` 的编排与评注文字、`website/**` 源码、`assets/**`：无复制授权，不得复制进商业项目（含内部代码库、文档、产品文案、官网）。
- `website/assets/brands/` 下 `openclaw.png`、`claude-duet.png` 等第三方品牌标识另涉商标权，权利归属与授权 `[未验证]`。
- 可做的：把该清单当作**线索源**，逐条访问论文/项目的原始出处，依各原始出处自身的许可证与条款独立判断；整理时自行撰写评注与结构，不复制其表达。事实性书目数据可独立采集。
- 若要直接复用该仓库内容，唯一路径是向 LowEntropyAI 取得明确的书面授权/许可证；本次未取证到任何授权文件 `[未验证]`。

---

## 6. 明确标记「不适合直接复制源码」的项目

| 项目 | 标记 | 原因（均带证据） |
|---|---|---|
| **LowEntropyAI/awesome-proactive-agent** | ❌ 禁止 | 无许可证（`/license` 404、`license: null`、根目录无 LICENSE、7 个常见文件名全 404、README/CONTRIBUTING/package.json 均无授权声明），默认全部权利保留，无复制授权基础 `[源码证据]`；`assets/LUCIDE-LICENSE.txt` 仅覆盖第三方图标 `[源码证据]` |
| **n8n-io/nod** | ❌ 禁止（整体）/ ⚠️ 有条件（剥离后） | `NOTICE:6-8` 与 `desktop/licenses/speech.md:3` 确认 `src/providers/local-speech/phonemizer-worker.ts` 及 Spellophone 0.2.1 / eSpeak NG 1.52.0 为 **GPL-3.0-or-later**，且「the application's root Apache-2.0 license does not replace the licenses of its third-party components」`[源码证据]`；另有 `radius.svg` 许可证不明、`composio.svg` 无宽松艺术作品许可证、Geist OFL 1.1、provider logos 品牌条款、CC BY 4.0 声音署名 `[源码证据]`；`speech.md:17` 自述资产清单不完整 `[源码证据]` |
| **openclaw/openclaw** | ⚠️ 有条件（不推荐整体复制） | MIT 主体宽松，但根目录含 `vendor/`、`Swabble/`、`skills/`、`patches/` 多来源代码 `[源码证据]` 文件树；`THIRD_PARTY_NOTICES.md` 记录并入 SQLite(PD)/Pi(MIT)/Octicons(MIT)/Hermes(MIT) `[项目文档]`；`skills/skill-creator/license.txt` = Apache-2.0、`DeviceModels/LICENSE.apple-device-identifiers.txt` = MIT `[源码证据]`；`vendor/a2ui/LICENSE` 404、`Swabble/LICENSE` 403 ⇒ 未核实 `[未验证]`；76+58 个 npm 依赖逐包许可证未核实 `[未验证]` |
| **topoteretes/cognee** | ⚠️ 有条件（不推荐整体复制） | Apache-2.0 主体可复用，但 `NOTICE.md:1-4` 归属必须保留 `[源码证据]`；`licenses/README.md:1-4` 有正文但 `licenses/` 内无实际第三方许可证文件、`NOTICE.md:6-10` 第三方来源栏为空 `[源码证据]`；项目自带强 copyleft 检测脚本（§10.3）`[源码证据]`；`pyproject.toml:22-294` 依赖树极庞大且无逐包许可证清单 `[未验证]` |
| **letta-ai/letta** | ⚠️ 有条件（不推荐整体复制） | Apache-2.0 主体可复用，但 `TERMS.md:24-26` 商标禁用、`TERMS.md:32` 服务责任条款 `[项目文档]`；`pyproject.toml@0.16.8` 依赖树无逐包许可证清单 `[未验证]` |
| **getzep/graphiti** | ✅ 可（约束明确） | Apache-2.0 条款清楚，`pyproject.toml` 依赖相对少且无仓库内 copyleft 声明 `[源码证据]`；须履行 §4 声明义务与 §3 专利报复 `[源码证据]`；`Zep-CLA.md` 贡献者专利条款 `[项目文档]` |
| **langchain-ai/langmem** | ✅ 可（约束最少） | MIT，唯一义务是保留版权+许可声明，无 NOTICE、无 copyleft、无附加限制 `[源码证据]` `LICENSE:1-20` |

---

## 7. 最高风险项（按优先级）

1. **n8n-io/nod 的 GPL-3.0-or-later 组件**：`NOTICE:6-8` + `desktop/licenses/speech.md:3`。这是 7 个项目中唯一明确出现的强 copyleft 代码，且项目方自己声明根 Apache-2.0 不覆盖它。若把 nod 的本地语音功能并入闭源商业分发，会触发 GPL 对整个衍生作品的源码开放义务。`[源码证据]`
2. **awesome-proactive-agent 无许可证**：`license: null` + `/license` 404 + 根目录无 LICENSE + 7 个文件名全 404。它是文献清单，最容易被「顺手复制 README 表格/评注」而引入无权复制的内容。`[源码证据]`
3. **第三方资产与商标**：nod 的 `radius.svg`（许可证不明）、`composio.svg`（无宽松艺术作品许可证）、Geist OFL、provider logos、CC BY 4.0 声音署名；awesome 的 `website/assets/brands/` 第三方品牌图；letta 的 `TERMS.md:24-26` 商标禁用。`[源码证据]`/`[项目文档]`
4. **openclaw 的 vendored 代码未完全清权**：`vendor/a2ui/LICENSE`、`Swabble/LICENSE` 未取到 `[未验证]`；`THIRD_PARTY_NOTICES.md` 已由认证 API 确认在 main 根目录（此前 jsDelivr 快照滞后造成的「不一致」已排除）`[源码证据]`。
5. **依赖树逐包许可证缺失**：cognee（200+ 行依赖）、letta、openclaw（76+58 个 npm 依赖）、nod、graphiti、langmem 均未在仓库内提供逐包许可证清单；cognee `licenses/README.md` 有正文但目录内无实际清单、`NOTICE.md` 第三方栏为空，且自带 `scripts/check_license_compatibility.py` 覆盖**当前运行环境**的 GPL/AGPL 检测（非静态清单，见 §10.3）。所有项目在纳入商业分发前都需要一次 SCA/依赖许可证扫描，本报告**不代为推断**这些第三方包的许可证。`[未验证]`
6. **Apache-2.0 §3 专利报复**：graphiti、cognee、letta、nod 均含「提起专利诉讼即终止专利授权」条款，商业主体的专利策略需纳入考量。`[源码证据]`

---

## 8. 证据索引（主要 URL / 路径）

- `https://api.github.com/repos/<owner>/<repo>`、`/license`、`/contents/`、`/tags?per_page=10`、`/releases/latest`、`/commits/main`（前 4 个用本机 curl；后 3 个用 WebFetch 服务端出口）
- **阶段二（`gh` 认证 API，5000/h）**：`/repos/<r>`、`/license`、`/git/trees/main?recursive=1`、`/contents/<path>?ref=main`（`content` 为 base64）、`/git/blobs/<sha>`、`/commits/main`、`/releases/latest`、`/tags?per_page=10`；原始响应与解码正文在 `/tmp/license-audit/auth/`。token 仅在 shell 变量流转，未打印、未写入任何文件与本报告。
- `https://cdn.jsdelivr.net/gh/<owner>/<repo>@main/<path>`（LICENSE / NOTICE / TERMS.md / pyproject.toml / package.json / README.md / CONTRIBUTING.md / 第三方声明文件；awesome 用 `@main`，letta 的 pyproject 用 `@0.16.8`）
- `https://data.jsdelivr.com/v1/package/gh/<owner>/<repo>@main`（7 个仓库完整文件树）
- `https://github.com/getzep/graphiti/blob/main/{LICENSE,pyproject.toml,Zep-CLA.md}`、`https://github.com/topoteretes/cognee/blob/main/{LICENSE,NOTICE.md,licenses/README.md,pyproject.toml,DCO.md}`、`https://github.com/letta-ai/letta/blob/main/{LICENSE,TERMS.md,pyproject.toml}`、`https://github.com/langchain-ai/langmem/blob/main/{LICENSE,pyproject.toml}`、`https://github.com/openclaw/openclaw/blob/main/{LICENSE,package.json,README.md,THIRD_PARTY_NOTICES.md,skills/skill-creator/license.txt}`、`https://github.com/n8n-io/nod/blob/main/{LICENSE,NOTICE,package.json,README.md,desktop/licenses/speech.md,public/fonts/Geist-OFL.txt,public/logos/SOURCES.md,public/logos/models/NOTICE.txt}`、`https://github.com/LowEntropyAI/awesome-proactive-agent/blob/main/{README.md,CONTRIBUTING.md,package.json,assets/LUCIDE-LICENSE.txt}`
- 本地只读缓存：`/tmp/jarvisai-research/getzep_graphiti/`（团队克隆，含 LICENSE / pyproject.toml / Zep-CLA.md）；`/tmp/license-audit/`（API 响应、解码文件、文件树、脚本）
- `git ls-remote https://github.com/<owner>/<repo>.git`（HEAD / tags）

---

## 9. 未取证 / 留白清单（`[未验证]`，不得推测补齐）

- 全部 7 个项目：`pyproject.toml` / `package.json` 中第三方依赖的**逐包许可证**未在仓库内提供清单；未发现 GPL/AGPL/SSPL/Commons Clause/Elastic/BSL 命名的依赖名，但未做逐包核实。
- langmem：最新 release 版本号（本机 `/releases/latest` 被限流）、commit SHA。
- openclaw：`vendor/a2ui/LICENSE` 与 `Swabble/LICENSE` 内容；`THIRD_PARTY_NOTICES.md` 未出现在 `@main` 文件树中（CDN 缓存可读）的版本一致性；76+58 个 npm 依赖的许可证；独立商标政策。
- nod：`desktop/licenses/COMPONENTS.md`（README 引用，CDN 404）；`radius.svg` / `composio.svg` 的确切授权；其余第三方资产完整清单（`speech.md:17` 自述不完整）。
- awesome：`website/assets/brands/` 第三方品牌标识的权利归属与授权；无任何授权文件可向作者主张复用。
- graphiti / cognee / letta：源码文件级版权头是否齐备（未逐文件扫描）；cognee `licenses/` 目录除空 README 外无内容。
- 所有项目：未在仓库内发现独立 TRADEMARK / BRAND 政策文件（除 letta `TERMS.md`、nod 的 logo 声明）。

---

---

## 10. 阶段二 · `gh` 认证 API 复核与增补（本节为最终权威结论）

第 1–9 节是阶段一在 API 限流下的受限通道取证记录；本节用恢复后的认证 API 逐条复核，并核实 team-lead 与 reflection-researcher 提供的补充线索。**凡与第 1–9 节冲突处，以本节为准**，更正清单见 §10.7。

### 10.0 复核方法与异常实录

- 本机 `gh` 已登录 github.com，`TOKEN="$(gh auth token)"` 仅在 shell 变量流转，curl 加 `-H "Authorization: Bearer $TOKEN"`。token 值未打印、未写入任何文件、未进入本报告。认证后 `/rate_limit` = `limit 5000 / used 50 / remaining 4950 / reset 1794477866`；`/repos/getzep/graphiti` HTTP 200。
- 端点：`/repos/<r>`、`/license`、`/git/trees/main?recursive=1`、`/contents/<path>?ref=main`、`/git/blobs/<sha>`、`/commits/main`、`/releases/latest`、`/tags?per_page=10`。原始响应与 base64 解码正文缓存在 `/tmp/license-audit/auth/`（`contents/` 为解码文件）。
- **cognee 404 异常已定位**：team-lead 消息中的 `topotertetes/cognee` 是拼写笔误（多一个 `t`）。带 token 请求该路径返回 `HTTP 404 {"message":"Not Found","status":"404"}`；正确路径 `topoteretes/cognee` 返回 `HTTP 200`（`full_name: topoteretes/cognee`，license `Apache-2.0`）。如实记录，非仓库消失。
- **openclaw 递归文件树超时**：`curl -m 100 .../git/trees/main?recursive=1` → `curl: (28) Operation timed out after 100015 milliseconds with 4645764 out of 20836133 bytes received`，HTTP 200 但为残包（exit 28）。改用非递归 `/git/trees/main` 取得根目录 100 条目（`truncated: False`），并以 jsDelivr 递归文件树补充。下一条可复现命令：`curl -C - -H "Authorization: Bearer $(gh auth token)" https://api.github.com/repos/openclaw/openclaw/git/trees/main?recursive=1 -o oc_tree.json`（大响应需续传）。
- **cognee `/contents/cognee-connectors/...` 后续复测 404**：包括 `/contents/cognee-connectors?ref=main`、`/contents/cognee-connectors/core/LICENSE?ref=main`、`/git/blobs/fd57f68790eb9919fc622902caf31f831f9c4e8f` 均返回 404；但同一窗口早前 `/contents/cognee-connectors/core/LICENSE?ref=main` 返回 **200** 且解码为 Apache-2.0 全文（11545 字节 / 201 行），且 `git/trees/main?recursive=1` 快照中 13 个 connector LICENSE 均为同一 blob `fd57f68790eb9919fc622902caf31f831f9c4e8f`（11344 字节，LF）。判定为**取证窗口内 main 分支更新导致的 API 路径不一致**，内容以已成功取到的 200 响应与 tree blob sha 为准，路径可达性标 `[源码取证受阻]`。下一条可复现命令：`curl -H "Authorization: Bearer $(gh auth token)" "https://api.github.com/repos/topotertetes/cognee/contents/cognee-connectors/core/LICENSE?ref=main"`。

### 10.1 Graphiti 的 CLA 对「复用源码 / 商业分发修改版」的影响（核实线索①）

`[项目文档]` `github.com/getzep/graphiti/blob/main/Zep-CLA.md` 全文（认证 API 解码，5648 字节）为 **Contributor License Agreement，约束对象是向 Zep 提交贡献的贡献者，不是下游使用者**：

- "Grant of Copyright License"：贡献者向 Zep「and to recipients of software distributed by Zep」授予 perpetual / worldwide / non-exclusive / no-charge / royalty-free / irrevocable 版权许可（含 prepare derivative works / sublicense / distribute）。
- "Grant of Patent License"：同样授予专利许可，并含专利报复终止：「If any entity institutes patent litigation … then any patent licenses granted to that entity under this Agreement … shall terminate as of the date such litigation is filed」。
- "Representations"：贡献者须保证有权授予、贡献为原创，并「include complete details of any third-party license or other restriction (including, but not limited to, related patents and trademarks)」；"Third-Party Submissions" 要求非原创作品单独标注来源。

**结论**：CLA **不改变** Apache-2.0 授予下游的权利，也不给复用者或商业分发修改版增加额外义务 `[项目文档]`。实际意义三点：(a) 保证上游代码已获贡献者授权、Zep 有权以 Apache-2.0 再分发；(b) 若 JarvisAI 向 graphiti 上游**回贡献**代码，需签署该 CLA，届时触发贡献者专利授权与诉讼终止条款；(c) 下游分发者的专利风险来自 Apache-2.0 `LICENSE §3` 自身的专利报复条款，而非 CLA。四象限 C/D 的边界不变（仍为 §4 声明义务 + §3 专利报复 + §6 商标）。

### 10.2 Graphiti 内置遥测的商业分发与隐私合规义务（核实线索①）

`[源码证据]` `github.com/getzep/graphiti/blob/main/graphiti_core/telemetry/telemetry.py`（认证 API 解码，117 行 / 3347 字节）与 `pyproject.toml`：

- `:18` `POSTHOG_API_KEY = 'phc_…'`（源码注释自述「public API key intended for client-side use and safe to commit」，属客户端公开 key，非机密）；`:19` `POSTHOG_HOST = 'https://us.i.posthog.com'`。
- `:22` `TELEMETRY_ENV_VAR = 'GRAPHITI_TELEMETRY_ENABLED'`；`:25-26` `CACHE_DIR = Path.home() / '.cache' / 'graphiti'`、`ANON_ID_FILE = CACHE_DIR / 'telemetry_anon_id'`。
- `:29-38` `is_telemetry_enabled()`：`env_value = os.environ.get(TELEMETRY_ENV_VAR, 'true').lower()`，**默认启用**（值为 true/1/yes/on 时启用），仅 pytest 运行期（`'pytest' in sys.modules`）禁用。
- `:76-88` `initialize_posthog()`：设置 `posthog.api_key` / `posthog.host`；ImportError 或其他异常时静默禁用。
- `:92-114` `capture_event()`：开关检查 → 初始化 → `get_anonymous_id()`（本地持久化 UUID）→ `posthog_client.capture(distinct_id=user_id, event=event_name, properties=event_properties)`；异常静默处理。
- `pyproject.toml:20` `"posthog>=3.0.0"` 属**主依赖**（非 optional）。

**商业化影响** `[源码证据]`：这不是许可证条款（Apache-2.0 允许移除/修改），而是**数据治理与隐私合规义务**。默认行为会把客户环境的使用事件发往 Zep 的 PostHog US 云，并在用户 home 目录落地匿名 ID。私有化 / 闭源 / 面向受监管客户分发时，应显式设置 `GRAPHITI_TELEMETRY_ENABLED=false`，或在分发版中默认关闭 / 移除该模块，并在产品文档中披露数据处理路径；否则可能触发 GDPR / 个人信息保护法下的告知、同意与跨境传输义务。该义务不改变四象限 C/D 的许可证结论，但属于 D 的交付前必办项。

### 10.3 cognee 自带的强 copyleft 防护机制（阶段二新增，第 ⑦ 项补强）

`[源码证据]` `github.com/topoteretes/cognee/blob/main/scripts/check_license_compatibility.py`（认证 API 解码，341 行 / 14945 字节）与 `cognee/tests/unit/ci/test_license_compatibility.py`：

- 文件头自述：「Fail when an installed package's license would extend to cognee's own code. **cognee is Apache-2.0. It imports its dependencies and loads the native libraries they vendor into its own process. When that code is under strong copyleft (GPL or AGPL), distributing cognee with it puts the combined work under those terms.**」
- `STRONG_COPYLEFT = {"GPL", "AGPL"}`；扫描每个已安装发行版的 `License-Expression`、`License` 字段、`License ::` classifiers，以及 `<pkg>.libs/` / `.dylibs/` 原生库内嵌的许可证标题；发现即输出 `COPYLEFT {name}: {where} {what}` 并以退出码 1 失败，提示「Drop the dependency, or record a reviewed decision in REVIEWED」；`REVIEWED: dict[str, str] = {}` 当前为空。
- 文档字符串明确排除：弱 copyleft（LGPL/MPL，只覆盖库本身）、作为子进程运行的独立程序（如 `pypandoc-binary` 的 GPL `pandoc`，属聚合而非合并作品）、带 linking exception 的 GPL（numpy/scipy 的 libgfortran `GPL-3.0-or-later WITH GCC-exception-3.1`）、带开放 OR 替代的 GPL（matplotlib FreeType `FTL OR GPL-2.0-or-later`）、专有 CUDA wheels；并点名风险案例 `PyMuPDF`（`GNU AFFERO GPL 3.0 or Artifex Commercial License`——商业许可替代「is not a choice an Apache-2.0 distribution can make」）。
- 单测参数化覆盖 `GPL-3.0-only OR LicenseRef-Commercial` → `{"GPL"}`、`Dual Licensed - GNU AFFERO GPL 3.0 or Artifex Commercial License` → `{"AGPL"}`、`(MIT OR Apache-2.0) AND GPL-3.0-only` → `{"GPL"}` 等。
- 运行方式（脚本内注释）：`uv run --no-sync python scripts/check_license_compatibility.py`；结果**只覆盖当前运行环境**（`uv.lock` 在其他 Python 版本/平台会解析出不同包与版本）。

**结论** `[源码证据]`：cognee 项目方主动治理依赖 copyleft，说明其依赖树中确实存在需判定的 GPL/AGPL 候选；但该脚本是**运行时检测，不是静态依赖许可证清单**，`REVIEWED` 为空表示当前环境无已批准例外。JarvisAI 复用/分发 cognee 时应自行运行该脚本并保留 `NOTICE.md:1-4` 归属。此前「依赖树庞大且无逐包清单 `[未验证]`」结论保留，补上这层项目自带治理证据。
另 `[源码证据]` 认证 API 全量文件树（6152 路径，truncated False）：`cognee-connectors/` 下 `core` 与 12 个 connector（apollo/asana/github/gmail/google-calendar/google-drive/google/linear/notion/obsidian/onenote/slack）各有 `LICENSE`，全部为同一 blob `fd57f68790eb9919fc622902caf31f831f9c4e8f`（11344 字节，Apache License 2.0 全文），条目 type 为 `blob`/`tree`（**非 gitlink**），无 `.gitmodules`；`licenses/README.md:1-4` 正文为「# Third party licenses / This folder contains the licenses of third-party open-source software that has been redistributed in this project. Details of included files and modifications can be found in [NOTICE](/NOTICE.md).」（229 字节 CRLF），但 `licenses/` 内无实际第三方许可证文件、`NOTICE.md:6-10` 第三方来源栏为空占位。

### 10.4 Letta：main / archive / tag 0.16.8 差异与当前活跃实现（核实线索④）

`[源码证据]`：

- 认证 API `/git/trees/main?recursive=1`：`letta-ai/letta` main 共 **15 个路径 / 10 个根条目**，全部为文档（`.github`、`AGENTS.md`、`AI_POLICY.md`、`CITATION.cff`、`CONTRIBUTING.md`、`LICENSE`、`PRIVACY.md`、`README.md`、`SECURITY.md`、`TERMS.md`），**无 `pyproject.toml`、无 `letta/` 源码**。这解释了阶段一 `cdn.jsdelivr.net/gh/letta-ai/letta@main/pyproject.toml` 返回 404——不是 CDN 缓存问题，而是 main 分支确实不含源码。
- `README.md:5`（认证 API 解码）：「The current source code lives in `letta-ai/letta-code`, which includes the agent harness, interactive terminal UI, App Server, channels, and the runtime used by the desktop and web apps.」；`:38`：「The `archive` branch contains the retired Letta V1 API server. Existing tags and releases remain available for reproducibility, but active projects should use the current source.」
- `AI_POLICY.md`（认证 API 解码）开头：「**Important, all agents must read this - the code in this repo is ARCHIVED**」；「The code is open source and free to use / adapt if you need to patch anything yourself … preserved on GitHub for reference purposes … we strongly recommend building on the actively maintained codebase」。
- tag `0.16.8` 有完整源码；`pyproject.toml@0.16.8:8` `license = {text = "Apache License"}`、`:3` `version = "0.16.8"`；LICENSE 为 Apache-2.0 标准全文。
- `letta-ai/letta-code`（认证 API `/repos/letta-ai/letta-code` + `/license`）：仓库存在，`default_branch: main`，`license.spdx_id = Apache-2.0`，`/license` `path: LICENSE`，`pushed_at 2026-11-12T06:55:49Z`，description「Agents that self-improve with experience」。

**结论**：许可证与第三方依赖审查以 tag `0.16.8` 为准（main 只是归档指针）`[源码证据]`。当前活跃实现 `letta-ai/letta-code` 同为 Apache-2.0 `[源码证据]`，但其依赖清单 / NOTICE / TERMS / 专利商标条款本次**未取证** `[未验证]`——若 JarvisAI 参考的是当前 Letta 实现而非 V1 归档代码，需对 letta-code 另做一轮许可证与依赖审查。
- reflection-researcher 共享的 LICENSE 条款行号已用认证 API 解码全文复核一致：`:66` 2. Grant of Copyright License、`:73` 3. Grant of Patent License、`:89` 4. Redistribution、`:130` 5. Submission of Contributions、`:138` 6. Trademarks、`:143` 7. Disclaimer of Warranty、`:153` 8. Limitation of Liability、`:176` END OF TERMS AND CONDITIONS `[源码证据]`。差异：本次认证 API `main` LICENSE 共 **190 行**，reflection-researcher 记为 202 行（其来源为 tarball 解压文件），行尾 / APPENDIX 计数口径不同，条款行号一致 `[源码证据]`。
- LangMem LICENSE 行号复核一致：`:1` MIT License、`:3` Copyright (c) 2025 LangChain、`:5-13` 授权 + 唯一条件、`:15-21` AS IS 免责；`pyproject.toml:7` `license = { file = "LICENSE" }`、`:3` `version = "0.0.30"` `[源码证据]`。

### 10.5 awesome-proactive-agent：全量递归复核（核实线索②）

`[源码证据]` 认证 API `/git/trees/main?recursive=1` 返回 **677 个路径、truncated: False**，其中匹配 license/copying/notice/.gitmodules/vendor 的仅 `assets/LUCIDE-LICENSE.txt` 一项；认证 API `/license` 返回 `404 Not Found`，repo 元信息 `license: null`，`/releases/latest` 返回 `404 Not Found`，`/tags` 返回 `[]`。`package.json`（认证 API 解码）无 `license` 字段。

即：在**全仓库递归范围**（不只看根目录）内确无项目级许可证文件；`assets/LUCIDE-LICENSE.txt` 为 ISC（Lucide 图标）+ 部分 Feather (MIT)，仅覆盖第三方图标。第 5 节「无许可证 ⇒ 默认全部权利保留、内容不可复制进商业项目」的结论不变且证据更强 `[源码证据]`。`website/assets/brands/` 含 `openclaw.png`、`claude-duet.png` 等第三方品牌标识，权利归属 `[未验证]`。

### 10.6 阶段二复核后的最终版本基线

| 项目 | 默认分支 | 最新 tag | 最新 release | main HEAD SHA（认证 API `/commits/main`） | pushed_at (UTC) |
|---|---|---|---|---|---|
| getzep/graphiti | `main` | `v0.31.2` | `v0.31.2`（2026-10-20） | `ebef986a0b2360211b65751c111cacb4a7d790eb`（committer 2026-11-11T01:25:27Z）；v0.31.2 tag SHA `d72407dcedac911e1be9fc15b55e8c05a3efcc36` | 2026-11-11T01:25:29Z |
| topoteretes/cognee | `main` | `v1.6.7` | `v1.6.7`（2026-11-06） | `8853378eae5366addb064e758e560a456146ae1a`（committer 2026-11-06T20:00:54Z）；v1.6.7 tag SHA `eaa33be5c58cd14584e64e3e0ed2e1479472ee09` | 2026-11-12T09:15:13Z |
| letta-ai/letta | `main` | `0.16.8` | `0.16.8`（2026-05-14） | `8816d3a8516893bfdc0fa14bfb1235226012e295`（committer 2026-10-18T22:28:01Z）；0.16.8 tag SHA `1131535716e8a31c9a437f8695e25ac98f203a24` | 2026-10-18T22:28:04Z |
| langchain-ai/langmem | `main` | 无 tag（`/tags` = `[]`） | 无（`/releases/latest` → `404 Not Found`） | `8620b986af5b0c7593e6b7fbece2998690d22d15`（committer 2026-11-03T15:25:33Z） | 2026-11-03T15:25:34Z |
| openclaw/openclaw | `main` | `v2026.11.5-beta.2`（`c0f42f648144b25b8945b9c56329eb13eb6d7754`） | `v2026.11.3`（2026-11-10） | `e333f7e3b845c80e9d349244574b3c97ebd27717`（committer 2026-11-12T09:17:27Z） | 2026-11-12T09:19:00Z |
| n8n-io/nod | `main` | `runtime-darwin-arm64-*` 构建产物 tag | `nod-v0.6.2`（2026-11-11，target `d4d07af6a14cf3a2716490d0509b680b6a2bcfa1`） | `f4fe0e31742599a05ff67a6f99cdd75953cabefc`（committer 2026-11-12T09:05:59Z） | 2026-11-12T09:06:02Z |
| LowEntropyAI/awesome-proactive-agent | `main` | 无 tag（`/tags` = `[]`） | 无（`/releases/latest` → `404 Not Found`） | `915ef8bd70d0d039d5c84ce3fe860e409beb1b10`（committer 2026-11-06T15:08:35Z） | 2026-11-06T15:08:41Z |

**多来源 SHA 差异说明**：openclaw 阶段一 WebFetch `/commits/main` = `193053576b0ab`（committer 06:54:04Z）、Agent C 限流前实测 `7ad0c95ab6c3`（来源：team-lead 转述，标注「Agent C 限流前实测」，本次未独立复核 `[未验证]`）、阶段二认证 API = `e333f7e3b845c`（09:17:27Z）；nod `git ls-remote` = `f4fe0e317425`（与认证 API 一致），Agent C 限流前实测 `33a7f99b3c85`（更早快照）。因仓库在取证窗口内持续推送，这些是不同时刻的快照，均如实记录，不硬写单一值。team-lead 转述的认证 API 元信息（graphiti v0.31.2 / Apache-2.0；cognee v1.6.7 / Apache-2.0；letta 0.16.8 / Apache-2.0；langmem 无 release / MIT；openclaw v2026.11.3 / MIT；nod nod-v0.6.2 / Apache-2.0；awesome 无 release / NONE）已逐项用认证 API 复核一致 `[源码证据]`。

### 10.7 更正清单（阶段一 → 阶段二）

| # | 阶段一表述 | 认证 API 复核结果 | 处理 |
|---|---|---|---|
| 1 | cognee `licenses/README.md` 为「空模板」、正文无内容 | 229 字节有正文（「# Third party licenses … Details … in [NOTICE](/NOTICE.md)」）；jsDelivr 快照滞后 | 已更正 §2 对照表 / §3.2 ⑦⑩ / §6 / §7 |
| 2 | openclaw `THIRD_PARTY_NOTICES.md` 「未列入 `@main` 文件树、缓存版本差异」 | 认证 API 非递归 `git/trees/main`（100 条目）确认在 main 根目录；CDN 与 API 两版内容一致 | 已更正 §2 / §3.5 ⑩ / §7 风险 4 |
| 3 | letta `pyproject.toml @main` 404 归因「CDN 缓存问题」 | main 仅 15 路径全为文档、无源码；须用 tag `0.16.8` | 已更正 §3.3 ① + §10.4 |
| 4 | langmem `/releases/latest` 与 commit SHA「未取得」 | `404 Not Found`（无 release）、main HEAD `8620b986…` | 已补实 §10.6 |
| 5 | 7 仓库 main HEAD SHA 缺失 | 认证 API `/commits/main` 全部补齐 | §10.6 |
| 6 | jsDelivr 递归文件树（graphiti 30 / cognee 47 / openclaw 59 根条目） | 认证 API（30 / 55 / 100）更多，属 **CDN 快照滞后**；涉及目录结构的判断一律以认证 API 为准 | §10.0 / §10.3 / §10.5 |

### 10.8 风险项补充（接第 7 节）

7. **Graphiti 内置 PostHog 遥测默认启用**（§10.2）：`telemetry.py:35-36` 默认 `true`，`pyproject.toml:20` `posthog>=3.0.0` 为硬依赖。商业 / 私有化分发的隐私合规交付前必办项，非许可证限制 `[源码证据]`。
8. **Letta V1 已归档、当前实现在 `letta-ai/letta-code`**（§10.4）：main 无源码，`README.md:5,38` 与 `AI_POLICY.md` 明示；若参考当前实现需另审 letta-code 依赖（本次 `[未验证]`）`[项目文档]`。
9. **cognee 依赖树含 GPL/AGPL 候选**（§10.3）：项目自带 `check_license_compatibility.py` 运行时检测但不是静态清单，`REVIEWED` 为空；分发前须运行该脚本并做 SCA `[源码证据]` + `[未验证]`。

### 10.9 更新后的留白清单（覆盖第 9 节）

- 全部 7 个项目：`pyproject.toml` / `package.json` 中第三方依赖的**逐包许可证**仍无静态清单；依赖名中未发现 GPL/AGPL/SSPL/Commons Clause/Elastic/BSL 字样，但未逐包核实 `[未验证]`。cognee 的 `check_license_compatibility.py` 仅覆盖当前运行环境。
- openclaw：`vendor/a2ui/LICENSE`、`Swabble/LICENSE` 内容未取到（认证 API 递归树 100s 超时收 4.6MB/20.8MB 残包）；76+58 个 npm 依赖逐包许可证；独立商标政策 `[未验证]`。
- nod：`desktop/licenses/COMPONENTS.md`（README 引用，CDN 404）；`radius.svg` / `composio.svg` 确切授权；其余第三方资产完整清单（`speech.md:17` 自述不完整）`[未验证]`。
- awesome：`website/assets/brands/` 第三方品牌标识权利归属与授权；无任何授权文件可向作者主张复用 `[未验证]`。
- letta：`letta-ai/letta-code`（当前活跃实现）的依赖清单 / NOTICE / TERMS / 商标条款未取证 `[未验证]`。
- graphiti / cognee / letta：源码文件级版权头是否齐备（未逐文件扫描）；cognee `licenses/` 目录除 README 外无实际许可证文件（已核实）`[未验证]`。
- 所有项目：未发现独立 TRADEMARK / BRAND 政策文件（除 letta `TERMS.md`、nod 的 logo 声明）。
- cognee `/contents/cognee-connectors/...` 后续复测 404（§10.0），connector LICENSE 内容以早前 200 响应与 tree blob sha 为准，路径可达性 `[源码取证受阻]`。

---

*报告完（阶段二认证 API 复核增补）— license-auditor，2026-11-12。**第 10 节为最终权威结论**；第 1–9 节为阶段一受限通道取证记录，被更正处见 §10.7。所有结论均可按第 8 节与 §10.0 的 URL / 路径复核。*

