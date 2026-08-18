/**
 * 应用错误码与用户可行动提示。
 *
 * 错误码由原生层 `src-tauri/src/error.rs` 定义，两处必须保持同步。
 */
export const ERROR_CODES = [
  'missing_key',
  'auth',
  'rate_limit',
  'model_unavailable',
  'bad_request',
  'provider_error',
  'timeout',
  'network',
  'canceled',
  'keychain',
  'storage',
  'invalid_request',
  'internal',
  'input_too_long',
  'empty_input',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface AppError {
  code: ErrorCode;
  message: string;
  detail?: string;
  status?: number;
}

/** 每类错误对应的下一步操作建议；`null` 表示无需额外提示。 */
const ACTIONS: Record<ErrorCode, string | null> = {
  missing_key: '打开设置填写该 Provider 的 API Key。',
  auth: '检查 Key 是否复制完整、是否已过期或被禁用。',
  rate_limit: '稍等片刻再试，或切换到其它 Provider / 模型。',
  model_unavailable: '在设置中更换模型，或确认账号已开通该模型。',
  bad_request: '缩短输入文本或更换模型后重试。',
  provider_error: '服务端暂时故障，稍后重试或切换 Provider。',
  timeout: '检查网络后重试；长文本可分段翻译。',
  network: '检查网络连接、VPN 或代理设置。',
  canceled: null,
  keychain: '确认系统钥匙串 / 凭据管理器可访问，必要时重启应用。',
  storage: '检查应用配置目录的写入权限。',
  invalid_request: '这是应用内部校验失败，请重启应用；若持续出现请反馈。',
  internal: '请重试；若持续出现请反馈问题。',
  input_too_long: '缩短文本后再翻译。',
  empty_input: null,
};

const FALLBACK_MESSAGES: Record<ErrorCode, string> = {
  missing_key: '尚未配置 API Key。',
  auth: '鉴权失败。',
  rate_limit: '触发限流。',
  model_unavailable: '模型不可用。',
  bad_request: '请求被服务端拒绝。',
  provider_error: '服务端错误。',
  timeout: '请求超时。',
  network: '网络请求失败。',
  canceled: '已取消。',
  keychain: '系统凭据库访问失败。',
  storage: '本地配置读写失败。',
  invalid_request: '请求校验失败。',
  internal: '发生未知错误。',
  input_too_long: '文本超出单次翻译上限。',
  empty_input: '请输入要翻译的内容。',
};

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

export function createError(code: ErrorCode, message?: string, detail?: string): AppError {
  return {
    code,
    message: message ?? FALLBACK_MESSAGES[code],
    ...(detail ? { detail } : {}),
  };
}

/**
 * 把任意抛出物（原生层返回的结构化错误、Error 实例、字符串）归一化为 `AppError`。
 * 未知形态一律归入 `internal`，保证界面永远拿得到可展示的文案。
 */
export function normalizeError(raw: unknown): AppError {
  if (typeof raw === 'object' && raw !== null && 'code' in raw) {
    const candidate = raw as Record<string, unknown>;
    if (isErrorCode(candidate.code)) {
      return {
        code: candidate.code,
        message:
          typeof candidate.message === 'string' && candidate.message.trim()
            ? candidate.message
            : FALLBACK_MESSAGES[candidate.code],
        ...(typeof candidate.detail === 'string' ? { detail: candidate.detail } : {}),
        ...(typeof candidate.status === 'number' ? { status: candidate.status } : {}),
      };
    }
  }
  if (raw instanceof Error) {
    return createError('internal', FALLBACK_MESSAGES.internal, raw.message);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return createError('internal', FALLBACK_MESSAGES.internal, raw);
  }
  return createError('internal');
}

export function actionFor(error: AppError): string | null {
  return ACTIONS[error.code] ?? null;
}

/** 用户主动取消不应作为错误展示。 */
export function isCanceled(error: AppError): boolean {
  return error.code === 'canceled';
}
