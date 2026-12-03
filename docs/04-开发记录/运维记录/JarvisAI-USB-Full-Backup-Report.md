# JarvisAI 项目 U 盘完整备份报告

生成时间：2026-11-11 22:11:34（本地时间 GMT+8）

> 本报告只记录文件名、大小、时间戳与哈希摘要，不包含任何 Token、API Key、密码、私钥或文件内容。

---

## 1. 备份目标

将 `D:\JarvisAI` 全目录（含源码、配置、`.git` 完整历史、`deliverables` 报告、JME Python 服务端、SQLite 及 WAL/SHM、Qdrant 本地数据、本地备份、隐藏/系统文件、未跟踪与忽略文件、`.env` 类及本地运行文件）复制到 U 盘 `F:\JarvisAI`。不排除任何项目文件，不删除源与目标任何内容。

## 2. 源目录与目标目录

| 项 | 值 |
| --- | --- |
| 源目录 | `D:\JarvisAI` |
| 目标目录 | `F:\JarvisAI` |
| 目标介质 | HIKSEMI USB 移动磁盘（Win32_LogicalDisk DriveType=2，BusType=USB，DiskNumber=3，MBR） |
| 目标文件系统 | FAT32，簇 32 KiB，卷序列号 E0E24E0F |
| 卷容量 / 复制前可用 | 62,898,110,464 B (58.59 GiB) / 62,898,012,160 B |
| 复制后可用 | 约 56.5 GiB（U 盘已用约 3.35 GiB） |
| 目标目录复制前状态 | 不存在（TARGET_ABSENT），写入探针通过；未清理、未覆盖、未格式化任何已有数据 |

## 3. 复制开始与结束时间

| 阶段 | 起 | 止 | 耗时 |
| --- | --- | --- | --- |
| 前置检查 | 20:41:22 | 20:49:27 | 约 8 分钟 |
| 主 Robocopy | 20:49:28 | 21:47:50 | 58 分 22 秒 |
| 增量补复制（5 轮）与逐项验证 | 21:47:50 | 22:11:34 | 约 23 分 44 秒 |
| 备份截止点 | — | **2026-11-11 22:11:34** | — |

主复制命令：

```
robocopy.exe D:\JarvisAI F:\JarvisAI /E /COPY:DAT /DCOPY:DAT /R:2 /W:2 /TEE /XJ /NP /NFL /NDL /LOG:<临时日志>
```

`/XJ` 用于不跟随目录联接；`/NFL /NDL /NP` 仅抑制控制台刷屏，不改变复制范围。未使用 `/MIR`、未使用 `/PURGE`、未执行任何 Git 写操作、未删除或移动源文件。

## 4. 源文件数量

| 时点 | 文件数 | 目录数 | 字节数 |
| --- | --- | --- | --- |
| 复制前基线（20:48） | 76,729 | 13,468 | 878,955,776 |
| 最后一次全盘对比（约 22:10） | 76,766 | 13,468 | 879,490,350 |
| 备份截止点（22:11:34）源仍在变化 | — | — | — |

复制期间源相对基线新增 37 个文件、31 个原有文件被修改，均来自 `jme/app`、`jme/tests`、`jme/__pycache__`、`.pytest_cache` 及 003-B 报告，证实开发任务持续写入。

## 5. 目标文件数量

| 项 | 值 |
| --- | --- |
| 目标文件数（22:11:34 截止点） | **76,766** |
| 目标目录数 | **13,468** |
| 目标文件总字节 | **879,490,442** |
| 目标枚举错误 | 0 |
| 目标额外文件（源中不存在的） | 0 |
| 目标缺失目录 | 0 |

## 6. 复制成功数量

| 阶段 | 结果 |
| --- | --- |
| 主 Robocopy 返回码 | **1**（0–7 为成功级；1 = 已成功复制文件） |
| 主复制目录 | 13,469 / 13,469 复制，0 失败 |
| 主复制文件 | 总计 76,735：复制 **76,729**，跳过 6（符号链接），0 mismatch，0 FAILED，0 extras |
| 主复制字节 | 总计 1019.45 m：复制 838.25 m，跳过 181.20 m（6 个链接指向内容，其实体文件已按普通文件复制） |
| Robocopy 错误行 | 0 |
| 增量补复制 | 5 轮，定向覆盖复制期间新增/变化文件；每轮最大返回码 1，无 FAILED |
| 最终内容验证 | 76,763 个文件通过全量 SHA-256 分阶段校验，截止点新增/变化的 3 个单独重验全部一致 |

## 7. 失败、跳过和遗漏文件

**复制失败：0 个。** 无文件被占用导致失败（复制前对 `jme\data\jme.db`、`jme.db-wal`、`jme.db-shm`、`jme\data\qdrant\collection\memories\storage.sqlite` 及本地运行文件做 `FileShare.None` 只读探测，结果全部 FREE）。

**跳过的 6 个文件符号链接**（`/XJ` 排除；均为 HuggingFace 模型缓存内部链接，目标为项目内相对路径，不存在指向项目外部的目录联接；FAT32 不支持符号链接，故链接结构未重建）：

| 相对路径 | 链接目标 |
| --- | --- |
| `jme\data\models\models--Qdrant--bge-small-zh-v1.5\snapshots\46fbe35fd4374a00fee7de77dfddaeb6dd6a2c59\config.json` | `..\..\blobs\60938626ad1097a0c1a14be4f8340e32c714a056` |
| 同上 `model_optimized.onnx` | `..\..\blobs\1294ea4b6331115a353d81f96b85e8c8d7fdcc284453d5b2fab5b016230aad38` |
| 同上 `special_tokens_map.json` | `..\..\blobs\a8b3208c2884c4efb86e49300fdd3dc877220cdf` |
| 同上 `tokenizer.json` | `..\..\blobs\cdb3043fc938fc918c06e66cf704c2ba58f88747` |
| 同上 `tokenizer_config.json` | `..\..\blobs\3a59388f0fd1bd22dec2ce7902c1be8e1fb84107` |
| `jme\data\models\models--Qdrant--bge-small-zh-v1.5\blobs\1294ea4b6331115a353d81f96b85e8c8d7fdcc284453d5b2fab5b016230aad38` | `..\..\blobs\9e\9eedf0673c9aa300264fe51ef8df7c22e09538e5512f8132f3c2b65ef8143076` |

对应实体 blob 文件全部已复制到 U 盘并按大小与 SHA-256 校验通过，其中最大实体 `jme\data\models\blobs\9e\9eedf0673c9aa300264fe51ef8df7c22e09538e5512f8132f3c2b65ef8143076` 为 94,781,076 字节（模型权重），源/目标 SHA-256 一致。数据未丢失，仅链接结构未保留。

**时间戳差异：** 76,712 个文件的时间戳在源与目标不完全相同，全部由 FAT32 的 2 秒时间戳精度导致（抽样差值 -0.2 ~ -1.9 秒，目标时间向上取整），不是内容差异。文件属性（含 `.git` 目录的 Hidden 属性）已保留；源本身无 Hidden/System 属性的文件。

**最后一次全盘对比（约 22:10）发现的 3 项差异**，均已在 22:11 补复制并单独 SHA-256 重验一致：

- `deliverables\reports\JarvisAI-P1-Task003B1-Security-Fix-Report.md`（新增，28,847 B）
- `jme\app\services\__pycache__\approval_service.cpython-313.pyc`（大小变化）
- `jme\app\services\extraction\__pycache__\engine.cpython-313.pyc`（大小变化）

**无法验证的文件：0 个。**

## 8. 文件大小核查结果

| 项 | 源（最后一次全盘对比） | 目标（截止点） |
| --- | --- | --- |
| 文件数 | 76,766 | 76,766 |
| 总字节 | 879,490,350 | 879,490,442 |
| 目录数 | 13,468 | 13,468 |

最后一次全盘比对：路径与大小一致 76,763 项、缺失 1 项、大小不一致 2 项、额外文件 0、缺失目录 0；这 3 项随后补复制并复核一致。目标比源多 92 字节，原因是两个清单采集时刻不同、源在此期间仍在被写入，不代表复制错误。

无单文件超过 4 GiB（FAT32 上限）；最长相对路径 199 字符，未触发路径限制。

## 9. SHA-256 校验结果

| 批次 | 范围 | 结果 |
| --- | --- | --- |
| 全量校验（21:56–22:06） | 76,763 个源文件逐一与其 U 盘副本比对 | 76,757 MATCH / 6 MISMATCH / 0 ERROR |
| 第一批补复制后重验（22:07） | 6 个 MISMATCH 文件 | 6 / 6 MATCH，且源在校验期间时间戳稳定 |
| 第二批补复制后重验（22:09:31） | 4 个差异文件 | 4 / 4 MATCH |
| 截止点补复制后重验（22:11:34） | 3 个差异文件 | 3 / 3 MATCH |
| 重要文件复核 | 10 个关键文件 | 10 / 10 MATCH |

全量校验中的 6 个 MISMATCH 全部是运行时缓存文件（`jme\tests\__pycache__\test_security_gate.cpython-313.pyc`、`jme\app\services\extraction\__pycache__\engine.cpython-313.pyc`、`jme\app\repositories\__pycache__\security_event_repository.cpython-313.pyc`、`jme\app\core\__pycache__\security_gate.cpython-313.pyc`、`jme\.pytest_cache\v\cache\lastfailed`、`jme\.pytest_cache\v\cache\nodeids`），成因为哈希执行期间 003-B 运行测试持续改写这些文件；已补复制并重验一致。

重要文件源 SHA-256（目标值相同）：

| 文件 | SHA-256 |
| --- | --- |
| `.git\HEAD` | `28d25bf82af4c0e2b72f50959b2beb859e3e60b9630a5e8c603dad4ddb2b6e80` |
| `.git\config` | `033b92b5f5675c680a3c5c20862a20f8af056156f886a507f10847beae29e5c6` |
| `package.json` | `03f59638ec934304a2f32bd1deee56bab55a70f9211f855e6975982367deb3b1` |
| `app.json` | `6ca3e9b6d9adfa535dc6b5603ef6899d03900c44f20991486a851d4846fff007` |
| `jme\data\jme.db` | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` |
| `jme\data\jme.db-wal` | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` |
| `jme\data\jme.db-shm` | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` |
| `jme\data\qdrant\collection\memories\storage.sqlite` | `f1b93c5f3d6dd32a0f1c7365ef04eb565cda88ea3b6b0e496224ec7b1fda94ae` |
| 模型实体 blob（94,781,076 B） | `1294ea4b6331115a353d81f96b85e8c8d7fdcc284453d5b2fab5b016230aad38` |
| `deliverables\reports\JarvisAI-P1-Task003B-JME-Security-Gate-Implementation.md` | `3567f5328d1ec6c443fbc70e9dfb04f294a1b0a585cc20ae98e43781dca89270` |

`.env.example`、`.jme_token`、`.pem` 等 15 个敏感命名文件按全量策略复制并纳入哈希校验，报告不列出其内容或摘要值。

## 10. Git 目录完整性

| 检查 | 结果 |
| --- | --- |
| `.git` 文件数 / 字节（源 → 目标） | 66 / 2,395,839 → 66 / 2,395,839 |
| `HEAD` 提交（源 / 目标） | `bd3361b987d9865f853fc61dfc10a0819d757499` / 相同 |
| `git log --oneline -5` 在 U 盘副本上 | 可读，main 分支历史完整 |
| `git fsck --full --no-dangling`（U 盘副本，只读） | 退出码 0，无损坏对象 |
| `.git` 目录 Hidden 属性 | 源与目标均为 Hidden，已保留 |
| Git 写操作 | 0（未执行 reset / clean / stash / checkout / commit） |

## 11. 数据库与 Qdrant 复制情况

| 项 | 结果 |
| --- | --- |
| `.db` / `.db-wal` / `.db-shm` / `.sqlite` 类文件 | 21 个，合计 3,200,512 B，源/目标大小逐一一致，0 mismatch |
| `jme\data\qdrant` | 3 个文件、184,914 B：`.lock`(13)、`meta.json`(581)、`collection\memories\storage.sqlite`(184,320)，源/目标一致 |
| `jme-backups` 内的历史数据库与 Qdrant 副本 | 全量复制，纳入路径/大小/哈希校验 |
| 复制前锁探测 | `jme.db`、`jme.db-wal`、`jme.db-shm`、`storage.sqlite` 全部 FREE，无活动写入占用 |
| 数据库内容修改 | 0（只做文件级读取与哈希） |

## 12. 是否存在未完成复制的文件

实体文件层面：**无未完成复制的文件**。0 失败、0 无法验证、0 额外文件、0 缺失目录；所有差异均已在 22:11:34 前补复制并复核。

已知限制（必须如实记录）：

1. **非单一时点一致性快照。** 复制期间检测到 003-B 持续写入（`jme/app` 源码、`jme/tests` 测试、`.pytest_cache`、`__pycache__`、`deliverables\reports\JarvisAI-P1-Task003B*-*.md`）。执行前检查未发现可协调的 003-B 进程或共享 Agent 任务，无通道请求其暂停写入，且按要求未擅自终止任何进程或服务。因此未取得快照隔离；本报告不将其标记为完整一致性备份。备份截止点 **2026-11-11 22:11:34** 之后源目录的任何变更不在 U 盘副本内。
2. **6 个文件符号链接结构未保留**（见第 7 节），因目标为 FAT32；其全部实体数据已复制并校验通过。
3. **时间戳精度差异** 76,712 项（FAT32 2 秒粒度），文件内容不受影响。
4. **NTFS 备用数据流 / ACL / 所有者** 不在 `/COPY:DAT` 范围内，且 FAT32 不支持；源未检测到 >4 GiB 文件，未触发 FAT32 单文件上限。

## 13. 最终备份结论

`F:\JarvisAI` 已落地 **76,766 个文件、13,468 个目录、879,490,442 字节**，覆盖源码、配置、完整 Git 历史、全部交付报告、JME 服务端、SQLite 与 WAL/SHM、Qdrant 本地数据、本地备份、隐藏目录及本地运行文件；Robocopy 主复制与全部增量补复制均 0 失败，全量 SHA-256 分阶段校验覆盖所有实体文件且最终无一不一致，Git 对象库 `fsck` 通过，数据库与 Qdrant 文件完整。

结论定性：**内容级完整校验通过，但不是单一时点的一致性备份**。原因是源目录在全程被 003-B 持续写入且无法协调暂停；若需要严格一致性副本，需在开发任务停止写入后重跑一次全量复制。6 个模型缓存符号链接的链接结构因 FAT32 限制未重建，实体数据完整。

本报告生成于备份验证完成之后，写入源目录 `deliverables\reports\`，**不在 U 盘副本内**（截止点统计不含本报告文件）。

## 14. 报告实际路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-USB-Full-Backup-Report.md
```
