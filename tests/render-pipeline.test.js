/**
 * render-pipeline.test.js — RenderPipeline 模块单元测试
 */
import { describe, it, expect, vi } from 'vitest';
import pipeline from '../src/js/renderers/render-pipeline.js';
import registry from '../src/js/renderers/renderer-registry.js';

describe('RenderPipeline', () => {
  it('无适用渲染器时应返回空结果', async () => {
    const container = document.createElement('div');
    const result = await pipeline.run(container, {});
    expect(result.success).toEqual([]);
    expect(result.failed).toEqual([]);
  });

  it('应顺序执行所有适用的渲染器', async () => {
    const container = document.createElement('div');
    container.innerHTML = '<code class="language-foo">bar</code>';

    const render1 = vi.fn(async () => {});
    const render2 = vi.fn(async () => {});

    registry.register({
      id: 'pipe-test-1',
      name: 'Pipe Test 1',
      codeBlockLanguages: ['foo'],
      detect(c) { return c.querySelectorAll('code.language-foo').length > 0; },
      render: render1,
    });

    registry.register({
      id: 'pipe-test-2',
      name: 'Pipe Test 2',
      codeBlockLanguages: ['foo'],
      detect(c) { return c.querySelectorAll('code.language-foo').length > 0; },
      render: render2,
    });

    const result = await pipeline.run(container, {});

    expect(render1).toHaveBeenCalled();
    expect(render2).toHaveBeenCalled();
    expect(result.success).toContain('pipe-test-1');
    expect(result.success).toContain('pipe-test-2');
    expect(result.failed).toEqual([]);
  });

  it('单个渲染器失败不应影响其他渲染器', async () => {
    const container = document.createElement('div');
    container.innerHTML = '<code class="language-bar">baz</code>';

    const goodRender = vi.fn(async () => {});
    const badRender = vi.fn(async () => { throw new Error('render error'); });

    registry.register({
      id: 'pipe-bad',
      name: 'Pipe Bad',
      codeBlockLanguages: ['bar'],
      detect(c) { return c.querySelectorAll('code.language-bar').length > 0; },
      render: badRender,
    });

    registry.register({
      id: 'pipe-good',
      name: 'Pipe Good',
      codeBlockLanguages: ['bar'],
      detect(c) { return c.querySelectorAll('code.language-bar').length > 0; },
      render: goodRender,
    });

    const result = await pipeline.run(container, {});

    expect(result.failed).toContain('pipe-bad');
    expect(result.success).toContain('pipe-good');
    expect(goodRender).toHaveBeenCalled();
  });

  it('应将渲染上下文传递给渲染器', async () => {
    const container = document.createElement('div');
    container.innerHTML = '<code class="language-ctx">test</code>';

    const ctxCapture = {};
    const render = vi.fn(async (c, ctx) => {
      Object.assign(ctxCapture, ctx);
    });

    registry.register({
      id: 'pipe-ctx',
      name: 'Pipe Ctx',
      codeBlockLanguages: ['ctx'],
      detect(c) { return c.querySelectorAll('code.language-ctx').length > 0; },
      render,
    });

    const ctx = { settings: { theme: 'dark' }, foo: 'bar' };
    await pipeline.run(container, ctx);

    expect(render).toHaveBeenCalledWith(container, ctx);
    expect(ctxCapture.foo).toBe('bar');
  });
});
