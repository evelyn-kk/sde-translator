import { useEffect, useRef, useState } from 'react';
import type { Lang } from '../services/types';
import { CheckIcon, ClearIcon, CopyIcon } from './Icons';

export interface TranslatePaneProps {
  lang: Lang;
  label: string;
  value: string;
  active: boolean;
  busy: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onSubmit: () => void;
  /** 粘贴拦截：返回 true 表示内容已被路由到另一侧，本栏不再插入。 */
  onPaste: (text: string) => boolean;
}

/**
 * 单侧语言栏。两侧都可编辑：用户在哪一侧输入，哪一侧就是原文。
 *
 * 译文流式写入时不打断用户在另一侧的输入，也不抢焦点。
 */
export function TranslatePane(props: TranslatePaneProps) {
  const { lang, label, value, active, busy, placeholder, onChange, onFocus, onSubmit, onPaste } =
    props;
  const [copied, setCopied] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const textareaId = `pane-${lang}`;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // 流式写入时把光标停在末尾，保证长译文自动滚到最新内容。
  useEffect(() => {
    const area = areaRef.current;
    if (!area || active || document.activeElement === area) return;
    area.scrollTop = area.scrollHeight;
  }, [value, active]);

  async function copy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // 剪贴板被系统拒绝时退回到手动选择，不弹错误打断翻译流程。
      areaRef.current?.select();
    }
  }

  return (
    <section className={`pane${active ? ' pane--active' : ''}`}>
      <header className="pane__head">
        {/* 可访问名由 textarea 的 aria-label 提供，这里只做视觉标注。 */}
        <span className={`pane__label${active ? ' pane__label--active' : ''}`} aria-hidden="true">
          {label}
          {active ? ' · 原文' : ''}
        </span>
        <div className="pane__tools">
          <button
            type="button"
            className="iconbtn"
            aria-label={`复制${label}`}
            title="复制"
            disabled={!value}
            onClick={copy}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
          <button
            type="button"
            className="iconbtn"
            aria-label={`清空${label}`}
            title="清空"
            disabled={!value || busy}
            onClick={() => {
              onChange('');
              areaRef.current?.focus();
            }}
          >
            <ClearIcon />
          </button>
        </div>
      </header>
      <textarea
        id={textareaId}
        ref={areaRef}
        className="pane__textarea"
        aria-label={label}
        lang={lang === 'zh' ? 'zh-CN' : 'en-US'}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData('text');
          if (pasted && onPaste(pasted)) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
    </section>
  );
}
