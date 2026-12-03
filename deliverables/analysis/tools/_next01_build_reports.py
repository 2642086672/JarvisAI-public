"""Build the three JMR-HISTORICAL-62 deliverables from the read-only extract.

Input : deliverables/analysis/jmr62-raw.json (produced by _next01_extract_62.py)
Output: JMR-HISTORICAL-62-ANALYSIS.md
        JMR-HISTORICAL-62-DECISION-PLAN.md
        JMR-HISTORICAL-62-DETAILS.csv

This script performs NO database access and NO proposal review. The per-row
classification below is a human-readable judgement recorded by the task agent
from the current source texts; it is not produced by an automatic write path.
"""
from __future__ import annotations

import csv
import json
import os
from collections import Counter
from typing import Any, Dict, List

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
RAW = os.path.join(ROOT, "deliverables", "analysis", "jmr62-raw.json")
OUT_DIR = ROOT

CLASS_CONFLICT = "真实冲突"
CLASS_DUPLICATE = "重复表达"
CLASS_UPDATE = "明确更新"
CLASS_INCOMPARABLE = "不再可比或可能失效"

# index -> (class, basis, uncertainty, action, reason, needs_user, needs_check, risk)
ANALYSIS: Dict[int, tuple] = {
    1: (
        CLASS_INCOMPARABLE,
        "A 是“截至 10 月 12 日实际”，B 是“某阶段 10 月目标值”；两段都含云呼接通率等指标，但一个是实际值、一个是目标值，且遗失/破损的统计口径不同（23 与百万票 5.39）。",
        "否：实际与目标的口径在原文中写明。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "实际值与目标值可以同时为真，覆盖任何一条都会丢失“实际 vs 目标”的对照信息。",
        "否",
        "否",
        "低",
    ),
    2: (
        CLASS_INCOMPARABLE,
        "A 是询问 GLP-1 类药物，B 是询问小米 AI 音箱刷固件；主题、对象、场景均不同。",
        "否：两条记忆之间没有共同属性。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "同属“用户曾询问”句式并不构成同一事实；合并会丢失独立信息。",
        "否",
        "否",
        "低",
    ),
    3: (
        CLASS_INCOMPARABLE,
        "A 是设备清单（iPhone 14 Pro、iPhone 8、MacBook Pro、SSD、AirPods），B 只说 iPhone 14 Pro 是主要真机测试设备；两者相容，B 是 A 中某一设备的用途补充。",
        "否：设备清单与设备用途不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "补充关系不是冲突；删除任一条都会丢失设备清单或测试用途。",
        "否",
        "否",
        "低",
    ),
    4: (
        CLASS_INCOMPARABLE,
        "A 描述 iPhone 终端与 Windows/NAS 后台的部署目标，B 描述数据可迁移、服务可恢复、隐私可控的非功能目标；主题不同但相容。",
        "否：两条是不同维度的产品目标。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同维度的目标可以并存，不存在需要二选一的值。",
        "否",
        "否",
        "低",
    ),
    5: (
        CLASS_DUPLICATE,
        "A 给出 JME 的全称、目录、技术栈和“权威长期记忆底座”定位，B 只是“JME 为记忆权威底座”的结论；B 的信息被 A 覆盖。",
        "否：同一事实的详细版与摘要版。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到更完整的一条。",
        "重复不会造成事实冲突，但保留两条会冗余；合并必须走 JME，不能由 JMR 直接写。",
        "否",
        "否",
        "低",
    ),
    6: (
        CLASS_INCOMPARABLE,
        "A 是当前主要开发环境（Windows 10/11，也使用 MacBook），B 是过去研究 Muse AI 反向代理时的环境（Windows 10）；一个是长期环境，一个是单次研究背景。",
        "否：时间和语义范围不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "历史研究背景不否定当前开发环境，覆盖会丢失经历信息。",
        "否",
        "否",
        "低",
    ),
    7: (
        CLASS_INCOMPARABLE,
        "A（已 MERGED）是物流快运行业、省区客服质管与理赔的概括，B 是 2022-08 起任品效改善岗的具体履历；行业/职责概括与带时间的岗位不矛盾。",
        "分类明确；但 A 已在 2026-11-18 被自动合并，来源状态发生变化。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "两条信息互补；A 的状态变化使其不再具备可审核的来源基础。",
        "否",
        "是：确认合并后的权威记忆是否同时保留行业、职责与岗位时间。",
        "低",
    ),
    8: (
        CLASS_INCOMPARABLE,
        "A 是工作类内容的表达偏好（准确、简洁、可落地），B 是助手整体人格风格（J.A.R.V.I.S.：正式、直接、有判断力）；属性不同。",
        "否：工作内容偏好与人格风格可以同时成立。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "把工作表达偏好与人格风格当成同一单值属性会误删有效偏好。",
        "否",
        "否",
        "低",
    ),
    9: (
        CLASS_INCOMPARABLE,
        "A 是已建立的“金华分拨监控需求收集”腾讯智能表格及流程，B 是希望把 OpenClaw 与腾讯智能表格结合改善流程；一个是现状，一个是工具设想。",
        "否：已建成流程与改进设想是不同事实。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "现状与设想可以并存，合并会混淆“已建立”和“希望结合”。",
        "否",
        "否",
        "低",
    ),
    10: (
        CLASS_INCOMPARABLE,
        "A 是求职方向（国际物流客服主管），B 是 GTX 1660 Ti 驱动咨询；主题完全无关。",
        "否：没有共同属性。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "仅因都使用“曾考虑/咨询”句式而被配对，不构成同一事实。",
        "否",
        "否",
        "低",
    ),
    11: (
        CLASS_INCOMPARABLE,
        "A 是 2022-08 起的岗位与时间，B 是职责范围（质管、仲裁、理赔、虚假问题件、升级工单）；岗位与职责是互补信息。",
        "否：时间履历与职责范围不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职责范围不否定具体岗位时间，合并会丢失时间线。",
        "否",
        "否",
        "低",
    ),
    12: (
        CLASS_DUPLICATE,
        "A（已 MERGED）是行业、省区客服质管与理赔的概括，B 是更完整的职责清单；A 的职责被 B 覆盖。",
        "分类明确；A 已在 2026-11-18 被自动合并。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "B 已包含 A 的职责范围；A 状态变化使其不可再审核。",
        "否",
        "是：确认合并目标已保留完整职责。",
        "低",
    ),
    13: (
        CLASS_INCOMPARABLE,
        "A 是职责包含虚假问题件治理与省区云呼管理，B 是 2023 年金华区虚假问题件治理“非常成功”的评价；职责与历史评价不同。",
        "否：职责是持续范围，评价是单次结果。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "评价不替代职责，覆盖会丢失“成功”这一历史事实。",
        "否",
        "否",
        "低",
    ),
    14: (
        CLASS_INCOMPARABLE,
        "A 是 2022-08 起的具体岗位，B 是公司归属与岗位涉及金华客服质管部、省区客服质管；两者互补。",
        "否：时间岗位与公司/部门信息不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "公司归属和岗位时间都是有效履历信息。",
        "否",
        "否",
        "低",
    ),
    15: (
        CLASS_INCOMPARABLE,
        "A 是工作类内容表达偏好，B 是称呼偏好“先生”；属性不同。",
        "否：没有共同单值属性。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "表达偏好与称呼偏好互不影响。",
        "否",
        "否",
        "低",
    ),
    16: (
        CLASS_INCOMPARABLE,
        "A 是设备清单，B 是 iPhone 在拍摄、剪辑、旅行素材管理中的使用方式；清单与用途互补。",
        "否：设备拥有与设备用途不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "用途细节是清单之外的有效信息。",
        "否",
        "否",
        "低",
    ),
    17: (
        CLASS_DUPLICATE,
        "A 是公司归属与岗位涉及部门，B（已 MERGED）是“物流快运行业、省区客服质管和理赔”的概括；B 被 A 的行业/岗位信息覆盖。",
        "分类明确；B 已在 2026-11-18 被自动合并。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "同一雇佣关系的不同粒度表述，B 状态变化后不再可比。",
        "否",
        "是：确认合并目标保留了公司与部门信息。",
        "低",
    ),
    18: (
        CLASS_CONFLICT,
        "A 要求“简洁直接”的回答，B 要求“正式、直接、充分、有判断力”；同属回答风格这一单值属性，但“简洁”与“充分”存在真实张力，系统无法判断哪一个优先。",
        "是：两者也可能被解释为“简洁但充分”，需要负责人确认实际偏好。",
        "保留待负责人判断；本轮不执行任何审核或改写。",
        "若直接覆盖，会丢失用户对简洁/充分程度的真实偏好；应先由负责人确认，再决定合并措辞或保持两条。",
        "是",
        "是：当面向用户确认“简洁”与“充分”的优先级。",
        "中",
    ),
    19: (
        CLASS_INCOMPARABLE,
        "A 是 OpenWrt 历史地址 192.168.31.82，B 是历史月薪约 3500 元；主题无关，且两条都自带“历史/可能已变化”标记。",
        "否：没有共同属性；两条都是历史快照。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同主题的历史快照不能互相覆盖，也不应因“可能过期”而删除。",
        "否",
        "否",
        "低",
    ),
    20: (
        CLASS_DUPLICATE,
        "A 是“我养了两只猫，喜欢去舟山海边拍视频”，B 是“用户养有两只猫”；养猫事实重复，A 另有旅行偏好。",
        "否：核心事实相同，A 多一个偏好。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 A。",
        "B 是 A 的子集，保留两条冗余；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    21: (
        CLASS_DUPLICATE,
        "A 是 JarvisAI 开发环境为 Windows、路径 D:\\JarvisAI，B 是“主要在 Windows 环境进行软件开发”；Windows 开发环境重复。",
        "否：同一环境事实的不同粒度。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 A。",
        "B 被 A 覆盖，A 另有项目路径；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    22: (
        CLASS_INCOMPARABLE,
        "A 是 JMR-02 的 WORDING_DIFF 映射裁定，B 是跳过 JMR-01 阶段 A/B 的历史决定；两个不同决策。",
        "否：决策对象不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同架构决策都有效，合并会丢失决策边界。",
        "否",
        "否",
        "低",
    ),
    23: (
        CLASS_INCOMPARABLE,
        "A 是项目根目录 D:\\JarvisAI，B 是 JME 子目录 D:\\JarvisAI\\jme 及技术栈；父目录与子模块互补。",
        "否：路径层级不同，不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "子模块信息是父目录之外的有效细节。",
        "否",
        "否",
        "低",
    ),
    24: (
        CLASS_INCOMPARABLE,
        "A 是 2022-08 起任品效改善岗，B 是 2024-07 起兼任或转入省区仲裁岗；两段带时间的履历可以同时为真。",
        "否：不是同一时间点的互斥值。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职业经历是时间序列，覆盖会丢失早期岗位。",
        "否",
        "否",
        "低",
    ),
    25: (
        CLASS_INCOMPARABLE,
        "A 是“后续曾计划再次前往普陀山及东极庙子湖”，B 是 2025-06-17 已前往普陀山祈求姻缘；计划与已发生事件不同。",
        "否：计划不等于已完成，也不否定已完成。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "计划与历史事件都是有效信息，覆盖会混淆是否成行。",
        "否",
        "否",
        "低",
    ),
    26: (
        CLASS_DUPLICATE,
        "A 是“涉及开发、架构、安全、数据、预算和不可逆操作时，助手不能擅自替用户作最终决定”，B 是“不得默认把同类决策授权给开发 Agent”；同一授权原则的不同表述。",
        "否：语义一致。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并。",
        "重复表述不构成冲突；保留两条只是冗余。",
        "否",
        "否",
        "低",
    ),
    27: (
        CLASS_INCOMPARABLE,
        "A 是虚假问题件治理与省区云呼管理，B 是货物异常调查、责任界定及赔付跟进；同属职责但覆盖不同子域。",
        "否：职责子集不同，可并存。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职责范围是并集关系，不是单值冲突。",
        "否",
        "否",
        "低",
    ),
    28: (
        CLASS_INCOMPARABLE,
        "A 是综合职责清单（质管、仲裁、理赔、虚假问题件、升级工单），B 是 2023 年金华区虚假问题件治理“非常成功”的评价；职责与历史评价不同。",
        "否：职责范围与单次评价不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "评价是职责之外的结果信息。",
        "否",
        "否",
        "低",
    ),
    29: (
        CLASS_DUPLICATE,
        "A 与 B 都是“物流快运行业、省区客服质管与理赔”的表述，B 更短；两条均已在 2026-11-18 被自动合并。",
        "分类明确；两条来源均已 MERGED。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "同一雇佣事实的重复表述，且已由 JME 自动合并。",
        "否",
        "是：确认合并后的权威记忆内容。",
        "低",
    ),
    30: (
        CLASS_INCOMPARABLE,
        "A 是 2024-07 起省区仲裁岗，B 是 2021-07 至 2022-07 金华分拨客服工单岗；两段履历时间相邻但不重叠。",
        "否：时间区间不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职业时间线需要保留全部阶段。",
        "否",
        "否",
        "低",
    ),
    31: (
        CLASS_DUPLICATE,
        "A 是完整行业/职责表述，B 是“用户从事物流快运行业”；B 被 A 覆盖，两条均已在 2026-11-18 被自动合并。",
        "分类明确；两条来源均已 MERGED。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "子集关系且已由 JME 自动合并。",
        "否",
        "是：确认合并后的权威记忆内容。",
        "低",
    ),
    32: (
        CLASS_INCOMPARABLE,
        "A 是 Memory Bridge / DeepSeek Harness 插件排在 iOS 完成之后，B 是语音系统放入 3.0；两个不同的路线图决策。",
        "否：决策对象不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同路线图决策互不否定。",
        "否",
        "否",
        "低",
    ),
    33: (
        CLASS_DUPLICATE,
        "A 是用户使用 iPhone 14 Pro、希望实际使用 JarvisAI 并讨论 Expo Go 路径，B 是 iPhone 14 Pro 为主要真机测试设备；同一设备用途的不同粒度。",
        "否：核心事实一致，A 多开发验收路径。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 A。",
        "B 被 A 覆盖，合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    34: (
        CLASS_DUPLICATE,
        "A 是希望被称呼为“先生”，B 是同一偏好加“但不需要每句话都刻意带上称呼”；B 是对 A 的细化，不是替换。",
        "否：B 在 A 基础上补充使用范围。",
        "建议后续以“忽略建议”关闭；由 JME 正式治理服务决定是否合并为一条更精确的偏好。",
        "两条并不矛盾；合并可减少冗余，但应保留“不必每句称呼”的限定。",
        "否",
        "否",
        "低",
    ),
    35: (
        CLASS_INCOMPARABLE,
        "A 是称呼偏好，B 是助手应主动规划、执行、汇报并具备独立判断；属性不同。",
        "否：称呼与工作方式无关。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同偏好维度可并存。",
        "否",
        "否",
        "低",
    ),
    36: (
        CLASS_DUPLICATE,
        "A 是完整职责清单，B 是其中的虚假问题件治理与省区云呼管理；B 是 A 的子集。",
        "否：职责范围重叠。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 A。",
        "子集关系不构成冲突；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    37: (
        CLASS_INCOMPARABLE,
        "A 是职责范围（虚假问题件、云呼），B 是 10 月目标值（认领率、遗失、破损、接通率、抽查票数）；职责与指标不同。",
        "否：主题不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职责与指标是不同事实层。",
        "否",
        "否",
        "低",
    ),
    38: (
        CLASS_INCOMPARABLE,
        "A 是升级工单、投诉、时效、分拨监控流程，B 是破损、遗失、时效仲裁与理赔跟进；职责子域互补。",
        "否：并集关系。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "两条职责可同时存在，覆盖会丢失子域。",
        "否",
        "否",
        "低",
    ),
    39: (
        CLASS_DUPLICATE,
        "A 是喜欢海边、对舟山有情感联系，B 是喜欢独自去舟山海边旅行并拍视频；B 是 A 的具体化。",
        "否：偏好一致，B 更具体。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 B。",
        "具体化表述不构成冲突；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    40: (
        CLASS_INCOMPARABLE,
        "A 是工作内容涉及破损、遗失、时效投诉，B 是时效投诉罚款曾控制在 10000 元以内；工作范围与历史绩效不同。",
        "否：范围与结果不矛盾。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "绩效结果不替代工作范围。",
        "否",
        "否",
        "低",
    ),
    41: (
        CLASS_INCOMPARABLE,
        "A 是 2022-08 起品效改善岗，B 是 2021-07 至 2022-07 工单岗；两段履历首尾相接，不重叠。",
        "否：时间区间不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "时间线需要保留前后两个阶段。",
        "否",
        "否",
        "低",
    ),
    42: (
        CLASS_INCOMPARABLE,
        "A 是 Windows 开发环境，B 是主要使用中文交流；不同属性。",
        "否：没有共同属性。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "开发环境与语言偏好互不影响。",
        "否",
        "否",
        "低",
    ),
    43: (
        CLASS_DUPLICATE,
        "A 是完整职责清单，B（已 MERGED）是行业/省区客服质管/理赔的概括；B 是 A 的子集。",
        "分类明确；B 已在 2026-11-18 被自动合并。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "子集关系且来源状态已变化。",
        "否",
        "是：确认合并后的权威记忆覆盖完整职责。",
        "低",
    ),
    44: (
        CLASS_DUPLICATE,
        "A 是“偏好中文交流，喜欢简洁直接的回答”，B 是“主要使用中文交流”；中文偏好重复，A 另有回答风格。",
        "否：核心事实一致。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 A。",
        "B 被 A 覆盖；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    45: (
        CLASS_INCOMPARABLE,
        "A 是 GLP-1 药物咨询，B 是破损率/百万票指标计算方法的咨询；主题无关。",
        "否：没有共同属性。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "仅因“曾询问”句式配对，不构成同一事实。",
        "否",
        "否",
        "低",
    ),
    46: (
        CLASS_INCOMPARABLE,
        "A 是虚假问题件治理与省区云呼，B 是破损、遗失、时效仲裁与理赔跟进；职责子域互补。",
        "否：并集关系。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职责范围可同时成立。",
        "否",
        "否",
        "低",
    ),
    47: (
        CLASS_INCOMPARABLE,
        "A 是升级工单、投诉、时效、分拨监控，B 是虚假问题件与省区云呼；职责子域互补。",
        "否：并集关系。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "职责范围可同时成立。",
        "否",
        "否",
        "低",
    ),
    48: (
        CLASS_DUPLICATE,
        "A 是喜欢独自去舟山海边旅行拍视频，B 是喜欢独自旅行、拍摄、记录生活；A 是 B 的具体实例。",
        "否：偏好一致，A 更具体。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 A。",
        "具体实例与概括不冲突；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    49: (
        CLASS_DUPLICATE,
        "A 是“用户从事物流快运行业”，B 是“我从事物流快运行业，负责省区客服质管和理赔工作”；A 被 B 覆盖，两条均已 MERGED。",
        "分类明确；两条来源均已 MERGED。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "子集关系且已由 JME 自动合并。",
        "否",
        "是：确认合并后的权威记忆内容。",
        "低",
    ),
    50: (
        CLASS_DUPLICATE,
        "A 与 B 都是 JarvisAI 长期目标清单（多模型多 Provider、记忆、Agent/工具、设备集成等），仅措辞和列举顺序不同。",
        "否：同一目标集合的不同表述。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并为一份完整目标清单。",
        "重复的目标清单会冗余；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    51: (
        CLASS_INCOMPARABLE,
        "A 是 JPA 首期权限范围 L0–L2，B 是 JME 为记忆权威底座；两个不同决策。",
        "否：决策对象不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同架构决策互不否定。",
        "否",
        "否",
        "低",
    ),
    52: (
        CLASS_INCOMPARABLE,
        "A 是助手采用 Jarvis 专业风格，B 是称呼用户为“先生”；属性不同。",
        "否：风格与称呼无关。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同偏好维度可并存。",
        "否",
        "否",
        "低",
    ),
    53: (
        CLASS_INCOMPARABLE,
        "A 是 J.A.R.V.I.S. 风格（正式、直接、有判断力），B 是称呼“先生”；属性不同。",
        "否：风格与称呼无关。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同偏好维度可并存。",
        "否",
        "否",
        "低",
    ),
    54: (
        CLASS_INCOMPARABLE,
        "A 是 JME 为记忆权威底座，B 是 JKG 采用 Minimal 知识图谱方向；两个不同决策。",
        "否：决策对象不同。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同架构决策互不否定。",
        "否",
        "否",
        "低",
    ),
    55: (
        CLASS_INCOMPARABLE,
        "A 是完整职责清单，B 是公司归属与部门；职责与组织信息互补。",
        "否：不同信息层。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "组织归属不替代职责范围。",
        "否",
        "否",
        "低",
    ),
    56: (
        CLASS_DUPLICATE,
        "A 是 J.A.R.V.I.S. 风格：正式、直接、有判断力，B 是偏好正式、直接、充分、有判断力的回答；同一风格偏好的不同表述。",
        "否：语义高度一致。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并。",
        "重复表述不构成冲突；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    57: (
        CLASS_DUPLICATE,
        "A 是工作内容涉及破损、遗失、时效投诉，B 是职责包含破损、遗失、时效仲裁及理赔跟进；B 覆盖 A。",
        "否：同一职责范围的不同粒度。",
        "建议后续以“忽略建议”关闭；如需收敛，由 JME 正式治理服务合并到 B。",
        "子集关系不构成冲突；合并须走 JME。",
        "否",
        "否",
        "低",
    ),
    58: (
        CLASS_DUPLICATE,
        "A（已 MERGED）是行业/职责/投诉处理，B 是工作内容涉及破损、遗失、时效投诉；B 被 A 覆盖。",
        "分类明确；A 已在 2026-11-18 被自动合并。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "子集关系且来源状态已变化。",
        "否",
        "是：确认合并后的权威记忆内容。",
        "低",
    ),
    59: (
        CLASS_DUPLICATE,
        "A（已 MERGED）是行业/职责/投诉处理，B 是职责包含破损、遗失、时效仲裁与理赔跟进；B 被 A 的职责范围覆盖。",
        "分类明确；A 已在 2026-11-18 被自动合并。",
        "无需处理；来源已合并，任何审核都会触发来源失效（VOID）。",
        "子集关系且来源状态已变化。",
        "否",
        "是：确认合并后的权威记忆内容。",
        "低",
    ),
    60: (
        CLASS_INCOMPARABLE,
        "A 是已知开发进度（T1.x、JME-1/2 等），B 是长期目标（多 Provider、Persona、Agent 等）；进度与目标不同。",
        "否：不同信息层。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "进度不否定目标，目标也不替代进度。",
        "否",
        "否",
        "低",
    ),
    61: (
        CLASS_INCOMPARABLE,
        "A 是 2026 年质量计划与遗失过程超 3/5/7 天管理，B 是无头件、一键卸车、驿站等改善方向；同属近期工作但子域不同。",
        "否：可以同时推进。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "不同改善方向是并集关系。",
        "否",
        "否",
        "低",
    ),
    62: (
        CLASS_INCOMPARABLE,
        "A 是 Expo Go 开发测试与最终独立 iOS Build，B 是 JarvisAI 3.0 语音方向；主题无关，且规则被标为 STATUS_CHANGE 属误判。",
        "否：没有状态变化关系。",
        "建议后续以“忽略建议”关闭；两条记忆都保留。",
        "把语音路线图当成开发方式的状态变化是错误配对。",
        "否",
        "否",
        "低",
    ),
}


def main() -> None:
    with open(RAW, encoding="utf-8") as handle:
        payload = json.load(handle)
    records: List[Dict[str, Any]] = payload["records"]
    if len(records) != 62:
        raise SystemExit(f"expected 62 records, found {len(records)}")
    if sorted(ANALYSIS) != list(range(1, 63)):
        raise SystemExit("classification table must cover indexes 1..62")

    rows = []
    for index, record in enumerate(records, 1):
        cls, basis, uncertainty, action, reason, needs_user, needs_check, risk = (
            ANALYSIS[index]
        )
        sources = record["sources"]
        source_ids = " | ".join(item["memory_id"] for item in sources)
        source_status = " | ".join(str(item["status"] or "缺失") for item in sources)
        source_content = " || ".join(
            (item["content"] or "（来源缺失）") for item in sources
        )
        drift = not record["all_sources_unchanged"]
        fingerprint = (
            "有效（指纹重算一致；当前来源未变化）"
            if not drift
            else "指纹完整；但来源状态已变化（MERGED），按审核规则会失效"
        )
        rows.append(
            {
                "提案ID": record["proposal_id"],
                "当前状态": record["status"],
                "规则": record["rule"],
                "当前分类": record["conflict_class"] or "无（非 CONFLICT 规则）",
                "来源记忆ID": source_ids,
                "来源记忆当前状态": source_status,
                "来源内容": source_content,
                "来源指纹是否有效": fingerprint,
                "来源是否变化": "是（已 MERGED）" if drift else "否",
                "提案创建时间": record["created_at"],
                "过期时间": record["expires_at"],
                "重新分析后的分类": cls,
                "分类依据": basis,
                "是否存在不确定性": uncertainty,
                "推荐处理动作": action,
                "推荐理由": reason,
                "是否需要用户判断": needs_user,
                "是否需要进一步核查": needs_check,
                "风险等级": risk,
            }
        )

    csv_path = os.path.join(OUT_DIR, "JMR-HISTORICAL-62-DETAILS.csv")
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    counts = Counter(row["重新分析后的分类"] for row in rows)
    drift_count = sum(1 for row in rows if row["来源是否变化"].startswith("是"))
    print("wrote", csv_path, "rows", len(rows))
    print("classes", dict(counts), "drift", drift_count)

    # Shared statistics block for both Markdown reports.
    stats = {
        "total": len(rows),
        "classes": counts,
        "drift": drift_count,
        "needs_user": sum(1 for row in rows if row["是否需要用户判断"] == "是"),
        "needs_check": sum(
            1 for row in rows if row["是否需要进一步核查"].startswith("是")
        ),
        "rules": Counter(row["规则"] for row in rows),
        "history_classes": Counter(row["当前分类"] for row in rows),
        "created": Counter(row["提案创建时间"] for row in rows),
        "pre_counts": payload["counts"],
    }
    with open(
        os.path.join(ROOT, "deliverables", "analysis", "jmr62-stats.json"),
        "w",
        encoding="utf-8",
    ) as handle:
        json.dump(stats, handle, ensure_ascii=False, indent=2, default=dict)
    print("stats", json.dumps(stats, ensure_ascii=False, default=dict))


if __name__ == "__main__":
    main()

