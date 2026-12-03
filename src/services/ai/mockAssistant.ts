import type { ChatMessage } from '@/types/chat';

export const MOCK_INITIAL_DELAY_MS = 160;
export const MOCK_CHUNK_DELAY_MS = 10;
export const MOCK_CHUNK_SIZE = 10;

export interface MockReply {
  content: string;
}

const MOCK_MARKER = '*本地模拟回复 · 未调用任何模型或网络*';

function truncate(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength)}…`
    : normalized;
}

function reportReply(topic: string): string {
  return `${MOCK_MARKER}

### 报告分析（模拟）

我先按“结论先行、证据其次、行动最后”的结构帮你拆解：**${topic}**

- **先看结论**：报告是否用一段话说明目标、结果与影响。
- **再看证据**：关键数字是否有口径、时间范围和来源。
- **最后看行动**：每个问题是否对应明确负责人和截止时间。

> 这是本地预设规则生成的示例结构，不包含对你真实文件的分析。

如果你把报告要点贴进来，我可以按这个结构继续模拟整理。`;
}

function planReply(): string {
  return `${MOCK_MARKER}

### 今日计划（模拟）

1. **确定唯一优先事项**：先完成最重要的一件，不并行铺开。
2. **安排两个专注时段**：上午处理需要思考的任务，下午处理沟通与收尾。
3. **留出缓冲**：给临时事项预留 30 分钟。
4. **结束前回顾**：记录完成项、未完成项和明天的第一步。

- 重要但不紧急：推进长期项目
- 紧急且重要：处理当天截止事项
- 可以延后：低价值的即时消息

需要我把它改写成更贴近你实际工作的清单吗？`;
}

function technicalReply(topic: string): string {
  return `${MOCK_MARKER}

### 技术问题拆解（模拟）

针对 **${topic}**，可以按下面的顺序排查：

1. 复现问题，并记录最小触发条件。
2. 检查输入、状态与网络边界，确认错误发生在哪一层。
3. 用日志或断点验证假设，不要同时修改多个变量。
4. 修复后补一个能覆盖该场景的测试。

\`\`\`ts
type Result =
  | { ok: true; value: string }
  | { ok: false; code: 'EMPTY' | 'FAILED' };

function parseInput(input: string): Result {
  if (input.trim().length === 0) {
    return { ok: false, code: 'EMPTY' };
  }
  return { ok: true, value: input.trim() };
}
\`\`\`

以上代码仅用于演示代码块渲染，不是针对真实项目的修复。`;
}

function summaryReply(topic: string): string {
  return `${MOCK_MARKER}

### 摘要（模拟）

**原文主题：** ${topic}

- 核心观点：先说明这段文字想解决什么问题。
- 关键信息：提炼人物、时间、数字与结论。
- 行动项：区分“已经决定”和“仍待确认”。

**一句话总结：** 这是一段由本地规则生成的摘要示例，用于验证长文本与 Markdown 展示。`;
}

function generalReply(topic: string, turnCount: number): string {
  return `${MOCK_MARKER}

### 我收到了你的第 ${turnCount} 条消息

你刚才说的是：**${topic}**

这是根据本地预设规则生成的演示回复，用来验证以下交互：

- 用户消息立即显示，助手进入生成状态；
- 支持连续多轮对话；
- 支持停止、重新生成、复制与删除；
- Markdown 标题、列表和强调可以正常渲染。

当前没有调用任何模型 API，也不会产生费用。你可以继续输入，观察多轮对话的上下文变化。`;
}

/**
 * 本地模拟助手。纯函数、无网络、无副作用。
 * 回复内容始终带“本地模拟回复”标记，避免被误认为真实模型输出。
 */
export function generateMockReply(
  messages: readonly ChatMessage[],
): MockReply {
  const userMessages = messages.filter((message) => message.role === 'user');
  const lastUserMessage = userMessages[userMessages.length - 1]?.content ?? '';
  const topic = truncate(lastUserMessage, 60);
  const normalized = lastUserMessage.toLowerCase();

  let content: string;
  if (/报告|汇报|review/i.test(lastUserMessage)) {
    content = reportReply(topic);
  } else if (/计划|安排|日程|todo|plan/i.test(normalized)) {
    content = planReply();
  } else if (/技术|代码|bug|报错|接口|typescript|react/i.test(normalized)) {
    content = technicalReply(topic);
  } else if (/总结|摘要|概括|summary/i.test(lastUserMessage)) {
    content = summaryReply(topic);
  } else {
    content = generalReply(topic, userMessages.length);
  }

  return { content };
}

export function splitMockReplyIntoChunks(content: string): string[] {
  const characters = Array.from(content);
  const chunks: string[] = [];
  for (let index = 0; index < characters.length; index += MOCK_CHUNK_SIZE) {
    chunks.push(characters.slice(index, index + MOCK_CHUNK_SIZE).join(''));
  }
  return chunks.length > 0 ? chunks : [''];
}
