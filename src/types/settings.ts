export type ThemePreference = 'system' | 'light' | 'dark';

/**
 * T1.3 只有本地模拟模式。字段保留为联合类型，后续阶段可扩展为
 * 'mock' | 'live'，但真实模式必须由用户显式配置 Provider 后才能启用。
 */
export type AiRunMode = 'local_mock';
