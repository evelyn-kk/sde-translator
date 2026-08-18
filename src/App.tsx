import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBanner } from './components/ErrorBanner';
import { SwapIcon } from './components/Icons';
import { SettingsPanel } from './components/SettingsPanel';
import { TitleBar } from './components/TitleBar';
import { TranslatePane } from './components/TranslatePane';
import * as bridge from './services/bridge';
import type { KeyStatus, Settings } from './services/bridge';
import { isCanceled, normalizeError, type AppError } from './services/errors';
import { detectLang, LANG_LABEL, otherLang } from './services/language';
import { resolveModel, resolveProvider } from './services/providers';
import { startTranslation, validate, type TranslationHandle } from './services/translator';
import { MAX_INPUT_CHARS, type Lang } from './services/types';

declare const __APP_VERSION__: string;

const DEFAULT_SETTINGS: Settings = {
  provider: 'deepseek',
  models: {},
  alwaysOnTop: true,
  theme: 'system',
  streaming: true,
};

const PLACEHOLDERS: Record<Lang, string> = {
  zh: '输入中文技术内容…',
  en: 'Type English technical text…',
};

export function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [keyStatuses, setKeyStatuses] = useState<Record<string, KeyStatus>>({});
  const [texts, setTexts] = useState<Record<Lang, string>>({ zh: '', en: '' });
  const [source, setSource] = useState<Lang>('zh');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const handleRef = useRef<TranslationHandle | null>(null);

  const target = otherLang(source);
  const provider = resolveProvider(settings.provider);
  const model = resolveModel(provider, settings.models[provider.id]);
  const sourceText = texts[source];
  const overLimit = sourceText.length > MAX_INPUT_CHARS;

  // ---------- 初始化 ----------

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [loaded, keys, status] = await Promise.allSettled([
        bridge.loadSettings(),
        bridge.apiKeyStatuses(),
        bridge.windowStatus(),
      ]);
      if (!alive) return;
      if (loaded.status === 'fulfilled') setSettings(loaded.value);
      if (keys.status === 'fulfilled') setKeyStatuses(indexByProvider(keys.value));
      if (status.status === 'fulfilled') {
        setCollapsed(status.value.collapsed);
        setFullscreen(status.value.fullscreen);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);

  // ---------- 翻译 ----------

  const cancel = useCallback(() => {
    handleRef.current?.cancel();
  }, []);

  const translate = useCallback(async () => {
    if (busy) return;

    // 原文栏为空但另一侧有内容时，自动按用户真正输入的那一侧发起翻译。
    let from = source;
    if (!texts[from].trim() && texts[otherLang(from)].trim()) {
      from = otherLang(from);
      setSource(from);
    }
    const to = otherLang(from);
    const text = texts[from];

    const invalid = validate(text);
    if (invalid) {
      setError(invalid.code === 'empty_input' ? null : invalid);
      return;
    }

    setError(null);
    setBusy(true);
    setTexts((prev) => ({ ...prev, [to]: '' }));

    const handle = startTranslation(
      {
        text,
        source: from,
        target: to,
        providerId: provider.id,
        model,
        stream: settings.streaming,
      },
      (partial) => setTexts((prev) => ({ ...prev, [to]: partial })),
    );
    handleRef.current = handle;

    try {
      const final = await handle.result;
      setTexts((prev) => ({ ...prev, [to]: final }));
    } catch (raw) {
      const appError = normalizeError(raw);
      if (!isCanceled(appError)) setError(appError);
    } finally {
      handleRef.current = null;
      setBusy(false);
    }
  }, [busy, source, texts, provider.id, model, settings.streaming]);

  // 组件卸载（窗口关闭）时终止在途请求。
  useEffect(() => () => handleRef.current?.cancel(), []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else if (busy) cancel();
        else if (error) setError(null);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        void translate();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, busy, error, cancel, translate]);

  // ---------- 设置 ----------

  const updateSettings = useCallback(
    async (next: Settings) => {
      const previous = settings;
      setSettings(next);
      try {
        if (next.alwaysOnTop !== previous.alwaysOnTop) {
          await bridge.setAlwaysOnTop(next.alwaysOnTop);
        }
        await bridge.saveSettings(next);
      } catch (raw) {
        setSettings(previous);
        setError(normalizeError(raw));
      }
    },
    [settings],
  );

  const saveKey = useCallback(async (providerId: string, key: string) => {
    try {
      const status = await bridge.saveApiKey(providerId, key);
      setKeyStatuses((prev) => ({ ...prev, [providerId]: status }));
      setError(null);
    } catch (raw) {
      setError(normalizeError(raw));
    }
  }, []);

  const deleteKey = useCallback(async (providerId: string) => {
    try {
      const status = await bridge.deleteApiKey(providerId);
      setKeyStatuses((prev) => ({ ...prev, [providerId]: status }));
    } catch (raw) {
      setError(normalizeError(raw));
    }
  }, []);

  // ---------- 窗口 ----------

  const guard = useCallback(async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (raw) {
      setError(normalizeError(raw));
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    const next = !collapsed;
    setCollapsed(next);
    void guard(() => bridge.setCollapsed(next));
  }, [collapsed, guard]);

  const toggleFullscreen = useCallback(() => {
    const next = !fullscreen;
    setFullscreen(next);
    void guard(() => bridge.setFullscreen(next));
  }, [fullscreen, guard]);

  /**
   * 粘贴到「语言不匹配」的空栏时，自动把内容放到正确的一侧。
   *
   * 浮窗的典型用法是复制一段文本直接粘贴，用户不该先判断该点哪一栏。
   * 只在目标栏为空时接管，避免覆盖用户已经写好的内容。
   */
  const routePaste = useCallback(
    (pane: Lang, pasted: string): boolean => {
      const detected = detectLang(pasted);
      if (detected === pane) return false;
      if (texts[pane].trim() || texts[detected].trim()) return false;
      setTexts((prev) => ({ ...prev, [detected]: pasted }));
      setSource(detected);
      window.requestAnimationFrame(() => document.getElementById(`pane-${detected}`)?.focus());
      return true;
    },
    [texts],
  );

  const directionLabel = `${LANG_LABEL[source]} → ${LANG_LABEL[target]}`;

  return (
    <div className={`app${collapsed ? ' app--collapsed' : ''}`}>
      <TitleBar
        title={collapsed ? `SDE 翻译器 · ${directionLabel}` : 'SDE 翻译器'}
        alwaysOnTop={settings.alwaysOnTop}
        collapsed={collapsed}
        fullscreen={fullscreen}
        settingsOpen={settingsOpen}
        onStartDrag={() => void guard(() => bridge.startDrag())}
        onToggleAlwaysOnTop={() =>
          void updateSettings({ ...settings, alwaysOnTop: !settings.alwaysOnTop })
        }
        onToggleCollapsed={toggleCollapsed}
        onToggleFullscreen={toggleFullscreen}
        onMinimize={() => void guard(() => bridge.minimizeWindow())}
        onResetWindow={() => {
          setCollapsed(false);
          setFullscreen(false);
          void guard(() => bridge.resetWindow());
        }}
        onToggleSettings={() => setSettingsOpen((open) => !open)}
        onClose={() => void guard(() => bridge.closeWindow())}
      />

      {settingsOpen ? (
        <SettingsPanel
          settings={settings}
          keyStatuses={keyStatuses}
          version={__APP_VERSION__}
          onChange={(next) => void updateSettings(next)}
          onSaveKey={saveKey}
          onDeleteKey={deleteKey}
          onOpenExternal={(url) => void guard(() => bridge.openExternal(url))}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      <div className="app__body">
        {(['zh', 'en'] as const).map((lang) => (
          <TranslatePane
            key={lang}
            lang={lang}
            label={LANG_LABEL[lang]}
            value={texts[lang]}
            active={source === lang}
            busy={busy}
            placeholder={PLACEHOLDERS[lang]}
            onChange={(value) => {
              setTexts((prev) => ({ ...prev, [lang]: value }));
              setSource(lang);
            }}
            onFocus={() => {
              if (!busy) setSource(lang);
            }}
            onSubmit={() => void translate()}
            onPaste={(pasted) => routePaste(lang, pasted)}
          />
        ))}
      </div>

      {error ? (
        <ErrorBanner
          error={error}
          onDismiss={() => setError(null)}
          onOpenSettings={() => {
            setError(null);
            setSettingsOpen(true);
          }}
        />
      ) : null}

      <div className="app__footer footer">
        <button
          type="button"
          className="directions"
          title="切换翻译方向"
          aria-label={`当前方向 ${directionLabel}，点击切换`}
          disabled={busy}
          onClick={() => setSource(target)}
        >
          <SwapIcon />
          <span>{directionLabel}</span>
        </button>
        <span className={`footer__meta${overLimit ? ' footer__meta--over' : ''}`}>
          {`${sourceText.length}/${MAX_INPUT_CHARS}`}
        </span>
        {/* 默认窗口只有约 288px 宽，模型名在窄窗口下让位给计数与按钮。 */}
        <span className="footer__model" title={`${provider.label} ${model}`}>
          {`${provider.label} ${model}`}
        </span>
        {busy ? (
          <button type="button" className="btn" onClick={cancel}>
            <span className="spinner" />
            取消
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--primary"
            disabled={!sourceText.trim() || overLimit}
            onClick={() => void translate()}
          >
            翻译
            <span className="btn__kbd">{shortcutLabel()}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function indexByProvider(list: KeyStatus[]): Record<string, KeyStatus> {
  return Object.fromEntries(list.map((status) => [status.provider, status]));
}

function shortcutLabel(): string {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
  return mac ? '⌘↵' : 'Ctrl+↵';
}
