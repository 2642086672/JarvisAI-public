// T1.6.2 migration: product-level billing classification for providers.
// service_type 是产品计费分类（订阅 / 按量付费 / 自定义），与 API 协议类型无关；
// preset_key 记录 Provider 由哪个预设目录项创建，便于模型目录合并与展示。
export const V004_PROVIDER_SERVICE_TYPE_SQL = String.raw`
ALTER TABLE providers
  ADD COLUMN service_type TEXT NOT NULL DEFAULT 'pay_as_you_go'
  CHECK (service_type IN ('subscription','pay_as_you_go','custom'));

ALTER TABLE providers
  ADD COLUMN preset_key TEXT;

PRAGMA user_version = 4;
`;
