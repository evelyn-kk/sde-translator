import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { StreamHandlers } from '../src/services/bridge';

// vi.mock 会被提升到文件顶部，工厂里不能引用普通的顶层变量。
const mocks = vi.hoisted(() => ({
  loadSettings: vi.fn(),
  saveSettings: vi.fn(),
  apiKeyStatuses: vi.fn(),
  saveApiKey: vi.fn(),
  deleteApiKey: vi.fn(),
  windowStatus: vi.fn(),
  setAlwaysOnTop: vi.fn(),
  setCollapsed: vi.fn(),
  minimizeWindow: vi.fn(),
  setFullscreen: vi.fn(),
  resetWindow: vi.fn(),
  startDrag: vi.fn(),
  closeWindow: vi.fn(),
  openExternal: vi.fn(),
  translateStream: vi.fn(),
  cancelTranslation: vi.fn(),
}));

vi.mock('../src/services/bridge', () => mocks);

const SETTINGS = {
  provider: 'deepseek',
  models: {},
  alwaysOnTop: true,
  theme: 'system' as const,
  streaming: true,
};

function delta(content: string) {
  return JSON.stringify({ choices: [{ delta: { content } }] });
}

/** 让下一次翻译按给定的增量序列返回。 */
function streamsBack(...chunks: string[]) {
  mocks.translateStream.mockImplementation(
    async (_id: string, _p: string, _r: unknown, handlers: StreamHandlers) => {
      for (const chunk of chunks) handlers.onPayload(delta(chunk));
      handlers.onDone();
    },
  );
}

/** 渲染并等待挂载时的设置 / Key / 窗口状态三个异步加载落地。 */
async function renderApp() {
  const result = render(<App />);
  await act(async () => {});
  return result;
}

function zhPane() {
  return screen.getByLabelText('中文') as HTMLTextAreaElement;
}
function enPane() {
  return screen.getByLabelText('English') as HTMLTextAreaElement;
}

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.loadSettings.mockResolvedValue(SETTINGS);
  mocks.apiKeyStatuses.mockResolvedValue([
    { provider: 'deepseek', configured: true, masked: '••••abcd' },
    { provider: 'kimi', configured: false },
    { provider: 'gemini', configured: false },
  ]);
  mocks.windowStatus.mockResolvedValue({
    alwaysOnTop: true,
    collapsed: false,
    fullscreen: false,
  });
  for (const fn of [
    mocks.saveSettings,
    mocks.setAlwaysOnTop,
    mocks.setCollapsed,
    mocks.minimizeWindow,
    mocks.setFullscreen,
    mocks.resetWindow,
    mocks.startDrag,
    mocks.closeWindow,
    mocks.openExternal,
    mocks.cancelTranslation,
  ]) {
    fn.mockResolvedValue(undefined);
  }
});

describe('双栏翻译', () => {
  it('渲染中英两栏并默认中→英', async () => {
    await renderApp();
    expect(zhPane()).toBeInTheDocument();
    expect(enPane()).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /当前方向 中文 → English/ })).toBeVisible();
  });

  it('中文输入翻译后写入英文栏，原文保留', async () => {
    const user = userEvent.setup();
    streamsBack('Bump ', 'the retry count.');
    await renderApp();

    await user.type(zhPane(), '把重试次数调大');
    await user.click(screen.getByRole('button', { name: /翻译/ }));

    await waitFor(() => expect(enPane().value).toBe('Bump the retry count.'));
    expect(zhPane().value).toBe('把重试次数调大');
  });

  it('在英文栏输入时方向自动变为英→中', async () => {
    const user = userEvent.setup();
    streamsBack('把重试次数调大');
    await renderApp();

    await user.type(enPane(), 'Bump the retry count');
    expect(screen.getByRole('button', { name: /当前方向 English → 中文/ })).toBeVisible();

    await user.click(screen.getByRole('button', { name: /^翻译/ }));
    await waitFor(() => expect(zhPane().value).toBe('把重试次数调大'));
  });

  it('方向按钮可手动切换', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: /当前方向 中文 → English/ }));
    expect(screen.getByRole('button', { name: /当前方向 English → 中文/ })).toBeVisible();
  });

  it('Cmd/Ctrl+Enter 触发翻译', async () => {
    const user = userEvent.setup();
    streamsBack('Deploy');
    await renderApp();

    await user.type(zhPane(), '部署');
    await user.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(enPane().value).toBe('Deploy'));
  });

  it('原文为空时翻译按钮禁用且不发请求', async () => {
    await renderApp();
    expect(screen.getByRole('button', { name: /^翻译/ })).toBeDisabled();
    expect(mocks.translateStream).not.toHaveBeenCalled();
  });

  it('超出字符上限时禁用翻译并高亮计数', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(zhPane());
    await user.paste('中'.repeat(5001));

    expect(screen.getByRole('button', { name: /^翻译/ })).toBeDisabled();
    expect(screen.getByText(/5001\/5000/)).toBeVisible();
  });

  it('把中文粘贴到空的英文栏时自动分流到中文栏', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.click(enPane());
    await user.paste('幂等重试');

    expect(zhPane().value).toBe('幂等重试');
    expect(enPane().value).toBe('');
    expect(screen.getByRole('button', { name: /当前方向 中文 → English/ })).toBeVisible();
  });

  it('目标栏已有内容时不擅自搬运粘贴内容', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.type(zhPane(), '已有内容');
    await user.click(enPane());
    await user.paste('幂等重试');

    expect(zhPane().value).toBe('已有内容');
    expect(enPane().value).toBe('幂等重试');
  });
});

describe('加载与取消', () => {
  it('请求中显示取消按钮且不可重复提交', async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    mocks.translateStream.mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    await renderApp();

    await user.type(zhPane(), '部署');
    await user.click(screen.getByRole('button', { name: /^翻译/ }));

    const cancelButton = await screen.findByRole('button', { name: '取消' });
    expect(screen.queryByRole('button', { name: /^翻译/ })).not.toBeInTheDocument();

    await user.click(cancelButton);
    expect(mocks.cancelTranslation).toHaveBeenCalledTimes(1);

    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: /^翻译/ })).toBeVisible());
  });

  it('取消后不显示错误条', async () => {
    const user = userEvent.setup();
    let reject: (reason: unknown) => void = () => {};
    mocks.translateStream.mockImplementation(
      () => new Promise<void>((_resolve, rej) => (reject = rej)),
    );
    await renderApp();

    await user.type(zhPane(), '部署');
    await user.click(screen.getByRole('button', { name: /^翻译/ }));
    await user.click(await screen.findByRole('button', { name: '取消' }));
    reject({ code: 'canceled', message: '已取消。' });

    await waitFor(() => expect(screen.getByRole('button', { name: /^翻译/ })).toBeVisible());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('错误提示', () => {
  it('失败时显示原因与建议，且不清空原文', async () => {
    const user = userEvent.setup();
    mocks.translateStream.mockRejectedValue({
      code: 'rate_limit',
      message: '触发限流，请稍后重试。',
      status: 429,
    });
    await renderApp();

    await user.type(zhPane(), '部署');
    await user.click(screen.getByRole('button', { name: /^翻译/ }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('触发限流');
    expect(alert).toHaveTextContent('稍等片刻再试');
    expect(zhPane().value).toBe('部署');
  });

  it('缺少 Key 时可从错误条直接进入设置', async () => {
    const user = userEvent.setup();
    mocks.translateStream.mockRejectedValue({
      code: 'missing_key',
      message: '尚未配置 deepseek 的 API Key，请在设置中填写。',
    });
    await renderApp();

    await user.type(zhPane(), '部署');
    await user.click(screen.getByRole('button', { name: /^翻译/ }));
    await user.click(await screen.findByRole('button', { name: /打开设置/ }));

    expect(screen.getByRole('dialog', { name: '设置' })).toBeVisible();
  });

  it('错误条可关闭', async () => {
    const user = userEvent.setup();
    mocks.translateStream.mockRejectedValue({ code: 'network', message: '网络请求失败。' });
    await renderApp();

    await user.type(zhPane(), '部署');
    await user.click(screen.getByRole('button', { name: /^翻译/ }));
    await user.click(await screen.findByRole('button', { name: '关闭提示' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('窗口控件', () => {
  it('置顶按钮切换并持久化', async () => {
    const user = userEvent.setup();
    await renderApp();
    await waitFor(() => expect(mocks.loadSettings).toHaveBeenCalled());

    await user.click(screen.getByRole('button', { name: '取消置顶' }));

    await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenCalledWith(false));
    expect(mocks.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ alwaysOnTop: false }),
    );
  });

  it('折叠后隐藏正文与底栏', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: '折叠窗口' }));

    expect(mocks.setCollapsed).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: '展开窗口' })).toBeVisible();
  });

  it('最小化、全屏、恢复默认尺寸与关闭都会调用原生命令', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.click(screen.getByRole('button', { name: '最小化' }));
    expect(mocks.minimizeWindow).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '全屏' }));
    expect(mocks.setFullscreen).toHaveBeenCalledWith(true);

    await user.click(screen.getByRole('button', { name: '退出全屏' }));
    expect(mocks.setFullscreen).toHaveBeenCalledWith(false);

    await user.click(screen.getByRole('button', { name: '恢复默认窗口大小' }));
    expect(mocks.resetWindow).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '关闭' }));
    expect(mocks.closeWindow).toHaveBeenCalled();
  });

  it('窗口状态变化不丢失已输入文本', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.type(zhPane(), '灰度发布');
    await user.click(screen.getByRole('button', { name: '折叠窗口' }));
    await user.click(screen.getByRole('button', { name: '展开窗口' }));

    expect(zhPane().value).toBe('灰度发布');
  });
});

describe('设置', () => {
  it('展示脱敏后的 Key 状态，不展示明文', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: '设置' }));

    expect(await screen.findByText('••••abcd')).toBeVisible();
    expect(screen.getAllByText('未配置').length).toBe(2);
  });

  it('保存 Key 后立即刷新状态并清空输入框', async () => {
    const user = userEvent.setup();
    mocks.saveApiKey.mockResolvedValue({
      provider: 'kimi',
      configured: true,
      masked: '••••wxyz',
    });
    await renderApp();
    await user.click(screen.getByRole('button', { name: '设置' }));

    const input = await screen.findByLabelText(/Kimi/);
    await user.type(input, 'sk-test-key-wxyz');
    await user.click(screen.getAllByRole('button', { name: '保存' })[1]!);

    await waitFor(() => expect(screen.getByText('••••wxyz')).toBeVisible());
    expect(input).toHaveValue('');
    expect(mocks.saveApiKey).toHaveBeenCalledWith('kimi', 'sk-test-key-wxyz');
  });

  it('切换模型后底栏同步显示', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: '设置' }));

    await user.selectOptions(await screen.findByLabelText('模型'), 'deepseek-reasoner');
    await user.click(screen.getByRole('button', { name: /返回翻译/ }));

    expect(screen.getByText(/DeepSeek deepseek-reasoner/)).toBeVisible();
    expect(mocks.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ models: { deepseek: 'deepseek-reasoner' } }),
    );
  });

  it('切换 Provider 后使用该 Provider 的默认模型', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: '设置' }));

    await user.selectOptions(await screen.findByLabelText('服务商'), 'gemini');
    await user.click(screen.getByRole('button', { name: /返回翻译/ }));

    expect(screen.getByText(/Gemini gemini-2\.5-flash/)).toBeVisible();
  });

  it('主题选择写入根元素', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.selectOptions(await screen.findByLabelText('主题'), 'dark');

    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('Esc 关闭设置面板', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
