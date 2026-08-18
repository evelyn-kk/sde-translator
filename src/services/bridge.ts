import { Channel, invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { normalizeError, type AppError } from './errors';
import type { ProviderHttpRequest } from './types';

/**
 * 前端与原生层之间唯一的调用出口。
 *
 * 所有失败都在这里归一化成 `AppError`，界面层不需要区分「原生抛出的结构化错误」
 * 和「IPC 本身失败」两种情况。
 */

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (raw) {
    throw normalizeError(raw);
  }
}

// ---------- 设置 ----------

export interface Settings {
  provider: string;
  /** Provider id -> 上次选择的模型。 */
  models: Record<string, string>;
  alwaysOnTop: boolean;
  theme: 'system' | 'light' | 'dark';
  streaming: boolean;
}

export const loadSettings = () => call<Settings>('load_settings');
export const saveSettings = (settings: Settings) => call<void>('save_settings', { settings });

// ---------- API Key ----------

export interface KeyStatus {
  provider: string;
  configured: boolean;
  /** 形如 `••••abcd`。原始 Key 永远不会进入前端。 */
  masked?: string;
}

export const apiKeyStatuses = () => call<KeyStatus[]>('api_key_statuses');
export const saveApiKey = (provider: string, key: string) =>
  call<KeyStatus>('save_api_key', { provider, key });
export const deleteApiKey = (provider: string) => call<KeyStatus>('delete_api_key', { provider });

// ---------- 窗口 ----------

export interface WindowStatus {
  alwaysOnTop: boolean;
  collapsed: boolean;
  fullscreen: boolean;
}

export const windowStatus = () => call<WindowStatus>('window_status');
export const setAlwaysOnTop = (value: boolean) => call<void>('set_always_on_top', { value });
export const setCollapsed = (value: boolean) => call<void>('set_collapsed', { value });
export const minimizeWindow = () => call<void>('minimize_window');
export const setFullscreen = (value: boolean) => call<void>('set_fullscreen', { value });
export const resetWindow = () => call<void>('reset_window');
export const startDrag = () => call<void>('start_drag');
export const closeWindow = () => call<void>('close_window');

// ---------- 翻译 ----------

export type StreamEvent = { kind: 'chunk'; data: string } | { kind: 'done' };

export interface StreamHandlers {
  onPayload(data: string): void;
  onDone(): void;
}

/**
 * 发起一次流式翻译。返回的 promise 在流结束时 resolve，失败时以 `AppError` reject。
 */
export function translateStream(
  requestId: string,
  provider: string,
  request: ProviderHttpRequest,
  handlers: StreamHandlers,
): Promise<void> {
  const channel = new Channel<StreamEvent>();
  channel.onmessage = (event) => {
    if (event.kind === 'chunk') handlers.onPayload(event.data);
    else handlers.onDone();
  };
  return call<void>('translate_stream', {
    request: {
      requestId,
      provider,
      url: request.url,
      body: request.body,
      stream: request.stream,
    },
    channel,
  });
}

export function cancelTranslation(requestId: string): Promise<void> {
  return call<void>('cancel_translation', { requestId });
}

// ---------- 外部链接 ----------

/** 在系统默认浏览器中打开地址；可打开的域名由原生 capabilities 限定。 */
export async function openExternal(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch (raw) {
    throw normalizeError(raw);
  }
}

export type { AppError };
