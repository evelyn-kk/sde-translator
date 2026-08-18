import { actionFor, type AppError } from '../services/errors';
import { CloseIcon } from './Icons';

export interface ErrorBannerProps {
  error: AppError;
  onDismiss: () => void;
  /** 「打开设置」入口：仅在缺少 / 无效 Key 时提供。 */
  onOpenSettings?: () => void;
}

const KEY_ERRORS = new Set(['missing_key', 'auth']);

/**
 * 错误提示条。永远不清空用户文本，只提示原因与下一步操作。
 * `detail` 展示 Provider 的原始错误摘要，方便用户自查；其中不含任何鉴权信息。
 */
export function ErrorBanner({ error, onDismiss, onOpenSettings }: ErrorBannerProps) {
  const action = actionFor(error);
  const showSettingsLink = Boolean(onOpenSettings) && KEY_ERRORS.has(error.code);

  return (
    <div className="banner" role="alert">
      <div className="banner__body">
        <span>{error.message}</span>
        {action ? (
          showSettingsLink ? (
            <button type="button" className="banner__action link" onClick={onOpenSettings}>
              {action}
            </button>
          ) : (
            <span className="banner__action">{action}</span>
          )
        ) : null}
        {error.detail ? <span className="banner__detail">{error.detail}</span> : null}
      </div>
      <button type="button" className="iconbtn" aria-label="关闭提示" onClick={onDismiss}>
        <CloseIcon size={11} />
      </button>
    </div>
  );
}
