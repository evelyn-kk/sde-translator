import {
  CloseIcon,
  CollapseIcon,
  ExitFullscreenIcon,
  ExpandIcon,
  FullscreenIcon,
  MinimizeIcon,
  PinIcon,
  ResetIcon,
  SettingsIcon,
} from './Icons';

export interface TitleBarProps {
  title: string;
  alwaysOnTop: boolean;
  collapsed: boolean;
  fullscreen: boolean;
  settingsOpen: boolean;
  onStartDrag: () => void;
  onToggleAlwaysOnTop: () => void;
  onToggleCollapsed: () => void;
  onToggleFullscreen: () => void;
  onMinimize: () => void;
  onResetWindow: () => void;
  onToggleSettings: () => void;
  onClose: () => void;
}

/**
 * 无边框窗口的自定义标题栏。
 *
 * 拖拽由原生 `start_drag` 发起；双击标题区等价于「恢复默认尺寸」。
 * 所有控件都是真实 button，保证键盘可达（Tab 序列与可见焦点环）。
 */
export function TitleBar(props: TitleBarProps) {
  const {
    title,
    alwaysOnTop,
    collapsed,
    fullscreen,
    settingsOpen,
    onStartDrag,
    onToggleAlwaysOnTop,
    onToggleCollapsed,
    onToggleFullscreen,
    onMinimize,
    onResetWindow,
    onToggleSettings,
    onClose,
  } = props;

  return (
    <div className="titlebar">
      <div
        className="titlebar__drag"
        onPointerDown={(event) => {
          // 只响应左键，且不吞掉标题栏内按钮的点击。
          if (event.button !== 0 || event.detail > 1) return;
          if ((event.target as HTMLElement).closest('button')) return;
          onStartDrag();
        }}
        onDoubleClick={onResetWindow}
      >
        <span className="titlebar__title">{title}</span>
      </div>

      <div className="titlebar__actions">
        <button
          type="button"
          className="iconbtn"
          aria-pressed={alwaysOnTop}
          aria-label={alwaysOnTop ? '取消置顶' : '置顶窗口'}
          title={alwaysOnTop ? '取消置顶' : '置顶窗口'}
          onClick={onToggleAlwaysOnTop}
        >
          <PinIcon />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-pressed={settingsOpen}
          aria-label="设置"
          title="设置"
          onClick={onToggleSettings}
        >
          <SettingsIcon />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-label="恢复默认窗口大小"
          title="恢复默认窗口大小（双击标题栏）"
          onClick={onResetWindow}
        >
          <ResetIcon />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开窗口' : '折叠窗口'}
          title={collapsed ? '展开窗口' : '折叠窗口'}
          onClick={onToggleCollapsed}
        >
          {collapsed ? <ExpandIcon /> : <CollapseIcon />}
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-label="最小化"
          title="最小化"
          onClick={onMinimize}
        >
          <MinimizeIcon />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-pressed={fullscreen}
          aria-label={fullscreen ? '退出全屏' : '全屏'}
          title={fullscreen ? '退出全屏' : '全屏'}
          onClick={onToggleFullscreen}
        >
          {fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
        </button>
        <button
          type="button"
          className="iconbtn iconbtn--danger"
          aria-label="关闭"
          title="关闭"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}
