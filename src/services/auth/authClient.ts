/**
 * 账户接口层（预留）。
 *
 * 当前后端尚未提供账户服务，所有方法返回 NotImplemented 错误，
 * 界面据此显示「服务未配置」，绝不伪造登录成功或假用户。
 *
 * 接入真实后端时只需：
 *   1. 设置 AUTH_BASE_URL（来自 app.json extra 或环境变量）；
 *   2. 把 request() 内的 NOT_CONFIGURED 分支替换为真实 fetch；
 *   3. 保持下列方法签名不变，界面与 store 无需改动。
 *
 * 安全约束：密码与 token 不写日志、不写 SQLite；token 只经 SecureStore 保存。
 */

export type AuthUser = {
  id: string;
  name: string;
  email: string | null;
  role: 'owner' | 'admin' | 'member';
  createdAt: string;
};

export type RegisterInput = {
  name: string;
  email: string;
  password: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string | null;
  user: AuthUser;
};

export type UserListPage = {
  items: AuthUser[];
  nextCursor: string | null;
};

export class AuthError extends Error {
  constructor(
    public readonly code:
      | 'NOT_CONFIGURED'
      | 'UNAUTHORIZED'
      | 'FORBIDDEN'
      | 'CONFLICT'
      | 'NETWORK'
      | 'UNKNOWN',
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export type AuthClient = {
  register(input: RegisterInput): Promise<AuthSession>;
  login(input: LoginInput): Promise<AuthSession>;
  logout(refreshToken: string | null): Promise<void>;
  me(accessToken: string): Promise<AuthUser>;
  listUsers(accessToken: string, cursor?: string): Promise<UserListPage>;
  updateUserRole(
    accessToken: string,
    userId: string,
    role: AuthUser['role'],
  ): Promise<AuthUser>;
  deleteUser(accessToken: string, userId: string): Promise<void>;
};

const NOT_CONFIGURED_MESSAGE = '账户服务尚未配置，暂不可用。';

function notConfigured(): never {
  throw new AuthError('NOT_CONFIGURED', NOT_CONFIGURED_MESSAGE);
}

/** 占位实现：所有调用均明确失败。 */
export const authClient: AuthClient = {
  register: async () => notConfigured(),
  login: async () => notConfigured(),
  logout: async () => {
    // 未配置时本地清理即可，无需远端调用。
  },
  me: async () => notConfigured(),
  listUsers: async () => notConfigured(),
  updateUserRole: async () => notConfigured(),
  deleteUser: async () => notConfigured(),
};

/** 当前是否已配置真实后端（界面用于决定是否显示「服务未配置」提示）。 */
export function isAuthBackendConfigured(): boolean {
  return false;
}
