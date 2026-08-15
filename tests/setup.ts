import '@testing-library/jest-dom/vitest';

// jsdom 未实现这些 API，但组件在流式写入与粘贴分流时会用到。
if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    window.setTimeout(() => cb(0), 0)) as typeof window.requestAnimationFrame;
}

if (!navigator.clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async () => {} },
    configurable: true,
  });
}
