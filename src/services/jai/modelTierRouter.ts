import { resolveChatSelection, type ResolvedSelection } from '@/services/ai/modelSelection';
import type { ProviderRepository } from '@/services/repositories/contracts';
import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import type { IntentCategory, JaiSettings } from './types';

/**
 * JAI-01：快慢模型省钱路由。
 *
 * - 轻量阶段（边界意图分类、步骤结果语义校验）：优先使用 `jai.fastModelRef`；
 *   未配置、不可用、缺 Key/价格/汇率时自动优雅回退到当前会话主力模型。
 * - 主力阶段（复杂多步规划、最终综合回答）：始终使用当前会话选定的主力模型。
 */

export interface ResolveModelTierParams {
  providerRepo: ProviderRepository;
  keyStore: SecureKeyStore;
  primarySelection: ResolvedSelection;
  jaiSettings: JaiSettings;
  tier: 'fast' | 'primary';
}

export interface ResolvedModelTier {
  selection: ResolvedSelection;
  usedFastModel: boolean;
}

export function shouldBypassPlanning(intent: IntentCategory): boolean {
  return intent === 'direct_chat';
}

export async function resolveModelForTier(
  params: ResolveModelTierParams,
): Promise<ResolvedModelTier> {
  const { providerRepo, keyStore, primarySelection, jaiSettings, tier } = params;

  if (tier === 'primary' || jaiSettings.fastModelRef === null) {
    return { selection: primarySelection, usedFastModel: false };
  }

  const ref = jaiSettings.fastModelRef.trim();
  if (ref.length === 0) {
    return { selection: primarySelection, usedFastModel: false };
  }

  // 如果轻量模型就是当前主力模型，直接复用，避免多余查询。
  if (ref === primarySelection.model.id || ref === primarySelection.model.apiModelId) {
    return { selection: primarySelection, usedFastModel: false };
  }

  try {
    let candidateId: string | null = ref;
    const directResolved = await resolveChatSelection(providerRepo, ref);

    let resolved =
      'reason' in directResolved
        ? null
        : directResolved.model.id === ref || directResolved.model.apiModelId === ref
          ? directResolved
          : null;

    // 若 ref 传的是 apiModelId 而非内部 model.id，尝试在已启用 Provider 中精确匹配。
    if (resolved === null) {
      const providers = (await providerRepo.listProviders()).filter((p) => p.enabled);
      for (const provider of providers) {
        const models = await providerRepo.listModels(provider.id);
        const match = models.find(
          (m) => m.enabled && (m.id === ref || m.apiModelId === ref),
        );
        if (match !== undefined) {
          candidateId = match.id;
          const byId = await resolveChatSelection(providerRepo, candidateId);
          if (!('reason' in byId) && byId.model.id === candidateId) {
            resolved = byId;
            break;
          }
        }
      }
    }

    if (resolved === null) {
      return { selection: primarySelection, usedFastModel: false };
    }

    const hasKey = await keyStore.hasApiKey(resolved.provider.id).catch(() => false);
    if (!hasKey) {
      return { selection: primarySelection, usedFastModel: false };
    }
    if (resolved.price === null) {
      return { selection: primarySelection, usedFastModel: false };
    }
    if (resolved.price.currency === 'USD' && resolved.fxRate === null) {
      return { selection: primarySelection, usedFastModel: false };
    }

    return { selection: resolved, usedFastModel: true };
  } catch {
    return { selection: primarySelection, usedFastModel: false };
  }
}
