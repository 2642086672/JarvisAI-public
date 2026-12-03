/**
 * PC-BRIDGE-01：pc_bridge_status 只读工具。
 *
 * - 只调用 GET /workspaces 与 GET /runs（PcBridgeClient.listWorkspaces / listRuns）；
 * - 不提供任何创建、审批、取消或执行能力；
 * - 回传正文只含 id、名称、分支、脏文件数与运行状态，不含 prompt、日志或令牌；
 * - 仅当地址与令牌都已配置时才由 defaultRegistry 注册。
 */

import { PcBridgeClient, PcBridgeError, type PcBridgeFetch } from '@/services/bridge/bridgeClient';
import { getPcBridgeTokenStore } from '@/services/security/apiKeyStore';
import type { ProviderRepository } from '@/services/repositories/contracts';
import {
  ToolExecutionError,
  type AgentTool,
  type ToolExecutionResult,
} from '@/types/tools';

export const PC_BRIDGE_STATUS_TOOL_NAME = 'pc_bridge_status';

const PC_BRIDGE_RESULT_TAG = 'pc-bridge-status';
const MAX_LISTED_ITEMS = 20;

export interface PcBridgeConnection {
  baseUrl: string;
  token: string;
}

export interface PcBridgeStatusToolDeps extends PcBridgeConnection {
  fetchImpl?: PcBridgeFetch;
}

/**
 * 异步读取工具所需连接参数。地址与令牌缺一则返回 null，调用方据此不注册工具。
 * 注意：注册表在引擎初始化时构建，修改配置后需要重启才会生效。
 */
export async function resolvePcBridgeConnection(
  repository: ProviderRepository,
): Promise<PcBridgeConnection | null> {
  try {
    const config = await repository.getPcBridgeConfig();
    if (config === null) {
      return null;
    }
    const tokenStore = await getPcBridgeTokenStore();
    const token = await tokenStore.readPcBridgeToken();
    if (token === null) {
      return null;
    }
    return { baseUrl: config.baseUrl, token };
  } catch {
    return null;
  }
}

export function createPcBridgeStatusTool(
  deps: PcBridgeStatusToolDeps,
): AgentTool<Record<string, unknown>> {
  return {
    name: PC_BRIDGE_STATUS_TOOL_NAME,
    description:
      '只读查询电脑工作台的白名单项目（分支、未提交文件数）与最近运行状态。不能创建、审批、取消或执行任何任务。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    async execute(): Promise<ToolExecutionResult> {
      try {
        const client = new PcBridgeClient({
          baseUrl: deps.baseUrl,
          token: deps.token,
          ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        });
        const workspaces = await client.listWorkspaces();
        const runs = await client.listRuns();
        const lines: string[] = [];
        lines.push(`项目（共 ${workspaces.length} 个）：`);
        for (const item of workspaces.slice(0, MAX_LISTED_ITEMS)) {
          lines.push(
            `- ${item.id} | ${item.name} | 分支 ${item.branch ?? '未知'} | 未提交文件 ${item.dirtyCount}`,
          );
        }
        lines.push(`最近运行（共 ${runs.length} 次）：`);
        for (const run of runs.slice(0, MAX_LISTED_ITEMS)) {
          lines.push(`- ${run.id} | 项目 ${run.workspaceId} | 状态 ${run.status}`);
        }
        const body = lines.join('\n');
        return {
          content: `<${PC_BRIDGE_RESULT_TAG}>\n${body}\n</${PC_BRIDGE_RESULT_TAG}>`,
          summary: `${workspaces.length} 个项目 · ${runs.length} 次运行`,
        };
      } catch (error) {
        if (error instanceof PcBridgeError) {
          throw new ToolExecutionError(error.message, 'upstream_error');
        }
        throw new ToolExecutionError('电脑工作台状态读取失败。', 'upstream_error');
      }
    },
  };
}
