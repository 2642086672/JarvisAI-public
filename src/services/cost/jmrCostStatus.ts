import { getJmeRuntime } from '@/services/jme/jmeProvider';
import { JmrClient } from '@/services/jmr/jmrClient';
import type { JmrStatus } from '@/types/jmr';

/**
 * Read-only JMR governance/cost snapshot for the cost page.
 *
 * Uses the already-initialized JME runtime (same base URL/token). It never
 * initializes a runtime or writes anything; if JME is not configured the page
 * shows "未连接" instead of inventing a budget.
 */
export async function readJmrCostStatus(): Promise<JmrStatus | null> {
  const runtime = getJmeRuntime();
  if (runtime === null) {
    return null;
  }
  const settings = await runtime.getSettings();
  if (!settings.enabled) {
    return null;
  }
  const token = await runtime.tokenStore.readJmeToken();
  if (token === null) {
    return null;
  }
  return new JmrClient({
    baseUrl: settings.baseUrl,
    timeoutMs: settings.timeoutMs,
  }).getStatus(token);
}
