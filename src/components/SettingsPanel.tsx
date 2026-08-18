import { useState } from 'react';
import type { KeyStatus, Settings } from '../services/bridge';
import { PROVIDERS, resolveModel, resolveProvider } from '../services/providers';
import type { TranslationProvider } from '../services/types';
import { BackIcon } from './Icons';

export interface SettingsPanelProps {
  settings: Settings;
  keyStatuses: Record<string, KeyStatus>;
  version: string;
  onChange: (next: Settings) => void;
  onSaveKey: (provider: string, key: string) => Promise<void>;
  onDeleteKey: (provider: string) => Promise<void>;
  onOpenExternal: (url: string) => void;
  onClose: () => void;
}

/**
 * 设置面板。
 *
 * API Key 输入框永远从空开始：应用不持有明文 Key，只能覆盖或删除，
 * 已配置状态用末 4 位掩码表示。
 */
export function SettingsPanel(props: SettingsPanelProps) {
  const { settings, keyStatuses, version, onChange, onOpenExternal, onClose } = props;
  const provider = resolveProvider(settings.provider);
  const model = resolveModel(provider, settings.models[provider.id]);

  return (
    <div className="settings" role="dialog" aria-label="设置">
      <div className="settings__scroll">
        <section className="settings__section">
          <h2 className="settings__title">翻译模型</h2>

          <div className="field">
            <label className="field__label" htmlFor="setting-provider">
              服务商
            </label>
            <select
              id="setting-provider"
              className="select"
              value={provider.id}
              onChange={(e) => onChange({ ...settings, provider: e.target.value })}
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                  {keyStatuses[p.id]?.configured ? '' : '（未配置 Key）'}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="setting-model">
              模型
            </label>
            <select
              id="setting-model"
              className="select"
              value={model}
              onChange={(e) =>
                onChange({
                  ...settings,
                  models: { ...settings.models, [provider.id]: e.target.value },
                })
              }
            >
              {provider.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="field__hint">
              {provider.models.find((m) => m.id === model)?.hint ?? ''}
            </span>
          </div>
        </section>

        <section className="settings__section">
          <h2 className="settings__title">API Key</h2>
          {PROVIDERS.map((p) => (
            <KeyField
              key={p.id}
              provider={p}
              status={keyStatuses[p.id]}
              onSave={props.onSaveKey}
              onDelete={props.onDeleteKey}
              onOpenExternal={onOpenExternal}
            />
          ))}
          <p className="field__hint">
            Key 保存在系统钥匙串 / 凭据管理器，不写入配置文件或日志；翻译时仅发送待译文本与模型参数。
          </p>
        </section>

        <section className="settings__section">
          <h2 className="settings__title">界面</h2>

          <div className="field">
            <label className="field__label" htmlFor="setting-theme">
              主题
            </label>
            <select
              id="setting-theme"
              className="select"
              value={settings.theme}
              onChange={(e) => onChange({ ...settings, theme: e.target.value as Settings['theme'] })}
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </div>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.streaming}
              onChange={(e) => onChange({ ...settings, streaming: e.target.checked })}
            />
            流式显示译文（逐字返回）
          </label>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.alwaysOnTop}
              onChange={(e) => onChange({ ...settings, alwaysOnTop: e.target.checked })}
            />
            窗口始终置顶
          </label>
        </section>

        <section className="settings__section">
          <h2 className="settings__title">关于</h2>
          <p className="field__hint">SDE 翻译器 v{version}</p>
        </section>
      </div>

      <div className="footer">
        <span className="footer__meta">设置会立即生效并保存</span>
        <button type="button" className="btn btn--primary" onClick={onClose}>
          <BackIcon size={12} />
          返回翻译
        </button>
      </div>
    </div>
  );
}

interface KeyFieldProps {
  provider: TranslationProvider;
  status: KeyStatus | undefined;
  onSave: (provider: string, key: string) => Promise<void>;
  onDelete: (provider: string) => Promise<void>;
  onOpenExternal: (url: string) => void;
}

function KeyField({ provider, status, onSave, onDelete, onOpenExternal }: KeyFieldProps) {
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const configured = status?.configured ?? false;

  async function run(action: () => Promise<void>) {
    setPending(true);
    try {
      await action();
      setDraft('');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="field">
      <label className="field__label" htmlFor={`key-${provider.id}`}>
        {provider.label}{' '}
        <span className={`keystate${configured ? ' keystate--ok' : ''}`}>
          {configured ? status?.masked : '未配置'}
        </span>
      </label>
      <div className="row">
        <input
          id={`key-${provider.id}`}
          className="input"
          type="password"
          value={draft}
          placeholder={configured ? '输入新 Key 可覆盖' : `粘贴 ${provider.label} API Key`}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim() && !pending) {
              void run(() => onSave(provider.id, draft.trim()));
            }
          }}
        />
        <button
          type="button"
          className="btn"
          disabled={!draft.trim() || pending}
          onClick={() => void run(() => onSave(provider.id, draft.trim()))}
        >
          保存
        </button>
        <button
          type="button"
          className="btn"
          disabled={!configured || pending}
          onClick={() => void run(() => onDelete(provider.id))}
        >
          删除
        </button>
      </div>
      <button type="button" className="link" onClick={() => onOpenExternal(provider.consoleUrl)}>
        获取 {provider.label} API Key ↗
      </button>
    </div>
  );
}
