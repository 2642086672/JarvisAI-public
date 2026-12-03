import Constants from 'expo-constants';
import { Platform } from 'react-native';
import packageJson from '../../package.json';

/**
 * 关于页的真实运行信息。
 *
 * 全部字段来自当前安装包的 Expo 元数据 / React Native 运行时，禁止写死版本号。
 * 拿不到的值保持 null，由界面显示“未提供”，绝不猜测。
 */

export interface AppInfoSource {
  expoConfig: {
    name?: string | null;
    version?: string | null;
    sdkVersion?: string | null;
    ios?: { buildNumber?: string | null } | null;
    android?: { versionCode?: number | null } | null;
  } | null;
  iosBuildNumber?: string | null;
  expoGoConfig?: unknown;
  expoVersion?: string | null;
  executionEnvironment?: string | null;
  appOwnership?: string | null;
  platformOS: string;
  platformVersion: string | number;
  isDev: boolean;
  packageVersion?: string | null;
  expoDependency?: string | null;
}

export type AppRuntimeKind =
  | 'expo-go'
  | 'dev-client'
  | 'standalone'
  | 'bare'
  | 'web'
  | 'unknown';

export interface AppInfo {
  appName: string;
  version: string | null;
  /** 当前二进制/配置中的 Build 编号。 */
  buildNumber: string | null;
  /** Info.plist 中的原生 Build；Expo Go 下为 null。 */
  nativeBuildNumber: string | null;
  /** package.json 的 version，仅用于技术信息，不等于应用版本。 */
  packageVersion: string | null;
  /** Expo SDK 版本；运行时未提供时回落到项目依赖声明。 */
  expoSdk: string | null;
  expoSdkFromDependency: boolean;
  /** Expo Go 客户端自身版本；独立构建下为 null。 */
  expoGoVersion: string | null;
  runtimeKind: AppRuntimeKind;
  runtimeLabel: string;
  platformLabel: string;
  platformVersion: string;
  isDev: boolean;
}

const PLATFORM_LABELS: Record<string, string> = {
  ios: 'iOS',
  android: 'Android',
  web: 'Web',
  windows: 'Windows',
  macos: 'macOS',
};

export function platformLabel(os: string): string {
  return PLATFORM_LABELS[os] ?? (os.length > 0 ? os : '未知平台');
}

/** 把 expo 依赖声明（如 "~58.0.23"）还原成可展示的版本号。 */
export function normalizeSemverSpec(spec: string | null | undefined): string | null {
  if (typeof spec !== 'string') {
    return null;
  }
  const trimmed = spec.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.replace(/^[\^~<>=v\s]+/, '') || null;
}

export function resolveRuntimeKind(source: AppInfoSource): AppRuntimeKind {
  if (source.platformOS === 'web') {
    return 'web';
  }
  const env = (source.executionEnvironment ?? '').toLowerCase();
  if (env === 'storeclient') {
    const isExpoGo =
      (source.expoGoConfig !== null && source.expoGoConfig !== undefined) ||
      (source.appOwnership ?? '').toLowerCase() === 'expo';
    return isExpoGo ? 'expo-go' : 'dev-client';
  }
  if (env === 'standalone') {
    return 'standalone';
  }
  if (env === 'bare') {
    return 'bare';
  }
  return 'unknown';
}

const RUNTIME_LABELS: Record<AppRuntimeKind, string> = {
  'expo-go': 'Expo Go 开发预览',
  'dev-client': '开发构建',
  standalone: '独立构建',
  bare: '原生工程构建',
  web: 'Web 运行',
  unknown: '未识别运行环境',
};

export function resolveAppInfo(source: AppInfoSource): AppInfo {
  const runtimeKind = resolveRuntimeKind(source);
  const configBuild =
    source.expoConfig?.ios?.buildNumber ??
    (source.expoConfig?.android?.versionCode !== undefined &&
    source.expoConfig?.android?.versionCode !== null
      ? String(source.expoConfig.android.versionCode)
      : null);
  const nativeBuild = source.iosBuildNumber ?? null;
  const runtimeSdk =
    typeof source.expoConfig?.sdkVersion === 'string' &&
    source.expoConfig.sdkVersion.length > 0
      ? source.expoConfig.sdkVersion
      : null;
  const dependencySdk = normalizeSemverSpec(source.expoDependency);

  return {
    appName: source.expoConfig?.name ?? 'JarvisAI',
    version: source.expoConfig?.version ?? null,
    buildNumber: nativeBuild ?? configBuild,
    nativeBuildNumber: nativeBuild,
    packageVersion: source.packageVersion ?? null,
    expoSdk: runtimeSdk ?? dependencySdk,
    expoSdkFromDependency: runtimeSdk === null && dependencySdk !== null,
    expoGoVersion:
      runtimeKind === 'expo-go' ? (source.expoVersion ?? null) : null,
    runtimeKind,
    runtimeLabel: RUNTIME_LABELS[runtimeKind],
    platformLabel: platformLabel(source.platformOS),
    platformVersion: String(source.platformVersion ?? ''),
    isDev: source.isDev,
  };
}

/** 当前安装 App 的真实元数据入口。 */
export function getAppInfo(): AppInfo {
  return resolveAppInfo({
    expoConfig: Constants.expoConfig
      ? {
          name: Constants.expoConfig.name,
          version: Constants.expoConfig.version,
          sdkVersion: Constants.expoConfig.sdkVersion,
          ios: Constants.expoConfig.ios,
          android: Constants.expoConfig.android,
        }
      : null,
    iosBuildNumber: Constants.ios?.buildNumber ?? null,
    expoGoConfig: Constants.expoGoConfig ?? null,
    expoVersion: Constants.expoVersion ?? null,
    executionEnvironment: Constants.executionEnvironment ?? null,
    appOwnership: Constants.appOwnership ?? null,
    platformOS: Platform.OS,
    platformVersion: Platform.Version,
    isDev: __DEV__,
    packageVersion: packageJson.version,
    expoDependency: packageJson.dependencies.expo,
  });
}

export const UNKNOWN_VALUE = '未提供';

export function displayValue(value: string | null | undefined): string {
  return value !== null && value !== undefined && value.trim().length > 0
    ? value
    : UNKNOWN_VALUE;
}
