/**
 * AGENT-TOOLS-01：可扩展工具注册表。
 *
 * 后续接入远程 OpenCode Bridge、GitHub API 或 iOS 本地工具时，
 * 只需实现 AgentTool 并 register；Agent 循环与 UI 无需改动。
 */

import type {
  AgentTool,
  OpenAIToolDefinition,
} from '@/types/tools';

export class ToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  register(tool: AgentTool): this {
    const name = tool.name.trim();
    if (name.length === 0) {
      throw new Error('工具名不能为空。');
    }
    this.tools.set(name, tool);
    return this;
  }

  get(name: string): AgentTool | null {
    return this.tools.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(): readonly AgentTool[] {
    return [...this.tools.values()];
  }

  /** 空注册表返回空数组：调用方据此不下发 tools 字段。 */
  toOpenAITools(): readonly OpenAIToolDefinition[] {
    return this.list().map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }
}