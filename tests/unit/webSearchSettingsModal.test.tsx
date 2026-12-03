import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { WebSearchSettingsModal } from '@/features/settings/WebSearchSettingsModal';
import { migrate } from '@/services/database/migrate';
import { setProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import {
  SecureKeyStore,
  setSecureKeyStore,
} from '@/services/security/apiKeyStore';
import { WEB_SEARCH_KEY_IDS } from '@/services/tools/webSearchSettings';
import { NodeSqlDb } from '../db/nodeSqlDb';

/**
 * AGENT-TOOLS-01：设置页联网搜索配置。
 * 验证搜索源切换落 app_settings，API Key 只落 SecureStore。
 */

class MemoryBackend {
  storage = new Map<string, string>();
  async getItemAsync(key: string): Promise<string | null> {
    return this.storage.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    this.storage.set(key, value);
  }
  async deleteItemAsync(key: string): Promise<void> {
    this.storage.delete(key);
  }
}

const TEST_KEY = 'test-tavily-secret-123';

describe('WebSearchSettingsModal', () => {
  let db: NodeSqlDb;
  let repo: SqliteProviderRepository;
  let backend: MemoryBackend;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    repo = new SqliteProviderRepository(db);
    setProviderRepository(repo);
    backend = new MemoryBackend();
    setSecureKeyStore(new SecureKeyStore(backend));
  });

  afterEach(async () => {
    await cleanup();
    setProviderRepository(null);
    setSecureKeyStore(null);
  });

  it('切换 Tavily 写入 app_settings，且不显示 Key 输入以外的东西', async () => {
    const view = await render(
      <WebSearchSettingsModal onClose={() => undefined} visible />,
    );

    await waitFor(() => {
      expect(view.getByText('自动（推荐 · 免配 Key）')).toBeTruthy();
    });

    await fireEvent.press(view.getByText('Tavily'));

    await waitFor(async () => {
      const saved = await repo.getWebSearchSettings();
      expect(saved.provider).toBe('tavily');
    });
    expect(await view.findByLabelText('Tavily API Key')).toBeTruthy();
  });

  it('保存 Key 只写 SecureStore，SQLite 中不得出现明文', async () => {
    const view = await render(
      <WebSearchSettingsModal onClose={() => undefined} visible />,
    );
    await fireEvent.press(view.getByText('Tavily'));
    const input = await view.findByLabelText('Tavily API Key');

    await fireEvent.changeText(input, TEST_KEY);
    await fireEvent.press(view.getByText('保存 Key'));

    const storageKey = `jarvisai.apikey.${WEB_SEARCH_KEY_IDS.tavily}`;
    await waitFor(() => {
      expect(backend.storage.get(storageKey)).toBe(TEST_KEY);
    });

    const rows = (await db.getAllAsync(
      'SELECT setting_key, setting_value FROM app_settings',
    )) as { setting_key: string; setting_value: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.setting_value).not.toContain(TEST_KEY);
    }

    // 展示脱敏态，不展示明文。
    await waitFor(() => {
      expect(view.queryByText(new RegExp(TEST_KEY))).toBeNull();
      expect(view.getByText(/已保存：/)).toBeTruthy();
    });
  });

  it('一键清除 Key 后 SecureStore 中不再存在', async () => {
    backend.storage.set(
      `jarvisai.apikey.${WEB_SEARCH_KEY_IDS.tavily}`,
      TEST_KEY,
    );
    await repo.setWebSearchSettings({ provider: 'tavily', maxResults: 5 });

    const view = await render(
      <WebSearchSettingsModal onClose={() => undefined} visible />,
    );
    await view.findByLabelText('Tavily API Key');
    await fireEvent.press(view.getByText('清除 Key'));

    await waitFor(() => {
      expect(
        backend.storage.get(`jarvisai.apikey.${WEB_SEARCH_KEY_IDS.tavily}`),
      ).toBeUndefined();
    });
  });

  it('搜索条数选择写回 app_settings', async () => {
    const view = await render(
      <WebSearchSettingsModal onClose={() => undefined} visible />,
    );
    await view.findByText('每次返回条数');
    await fireEvent.press(view.getByText('8 条'));

    await waitFor(async () => {
      const saved = await repo.getWebSearchSettings();
      expect(saved.maxResults).toBe(8);
    });
  });

  it('选择阿里云原生联网（Beta）：持久化 dashscope_native，且不要求输入 Key', async () => {
    const view = await render(
      <WebSearchSettingsModal onClose={() => undefined} visible />,
    );
    await waitFor(() => {
      expect(view.getByText('自动（推荐 · 免配 Key）')).toBeTruthy();
    });

    await fireEvent.press(view.getByText('阿里云原生联网（Beta）'));

    await waitFor(async () => {
      const saved = await repo.getWebSearchSettings();
      expect(saved.provider).toBe('dashscope_native');
    });
    expect(view.queryByLabelText(/API Key/)).toBeNull();
    expect(view.getByText(/enable_search: true/)).toBeTruthy();
  });
});