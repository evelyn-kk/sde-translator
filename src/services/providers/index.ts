import type { ProviderId, TranslationProvider } from '../types';
import { deepseekProvider } from './deepseek';
import { geminiProvider } from './gemini';
import { kimiProvider } from './kimi';

/**
 * Provider 注册表。
 *
 * 新增 Provider 需要三处同步改动：这里、`src-tauri/src/providers.rs` 的主机白名单、
 * 以及用户文档中的 Key 申请说明。
 */
export const PROVIDERS: TranslationProvider[] = [deepseekProvider, kimiProvider, geminiProvider];

const BY_ID = new Map<string, TranslationProvider>(PROVIDERS.map((p) => [p.id, p]));

export function getProvider(id: string): TranslationProvider | undefined {
  return BY_ID.get(id);
}

/** 取 Provider；id 非法时回退到第一个，保证界面永远可用。 */
export function resolveProvider(id: string | undefined): TranslationProvider {
  return (id ? BY_ID.get(id) : undefined) ?? PROVIDERS[0]!;
}

/** 取模型；模型名不在该 Provider 的清单中时回退到默认模型。 */
export function resolveModel(provider: TranslationProvider, model: string | undefined): string {
  return provider.models.some((m) => m.id === model) ? model! : provider.defaultModel;
}

export type { ProviderId };
export { deepseekProvider, geminiProvider, kimiProvider };
