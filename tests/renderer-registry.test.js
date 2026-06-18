/**
 * renderer-registry.test.js — RendererRegistry 模块单元测试
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import registry from '../src/js/renderers/renderer-registry.js';

// 注意: registry 是单例，测试间需要清理
// renderer-registry 没有提供 remove 方法，这里我们测试注册和查询功能

describe('RendererRegistry', () => {
  beforeEach(() => {
    registry.clear();
  });

  describe('register — 代码块渲染器', () => {
    it('应成功注册一个有效的渲染器', () => {
      registry.register({
        id: 'test-renderer',
        name: 'Test Renderer',
        codeBlockLanguages: ['testlang'],
        detect(container) {
          return container.querySelectorAll('code.language-testlang').length > 0;
        },
        async render(container, ctx) {
          // noop
        },
      });
      expect(registry.getAll().length).toBe(1);
    });

    it('缺少必要字段时不应注册', () => {
      const warnSpy = vi.fn();
      const origWarn = console.warn;
      console.warn = warnSpy;

      registry.register({ id: 'bad' });
      expect(registry.getAll().length).toBe(0);
      expect(warnSpy).toHaveBeenCalled();

      console.warn = origWarn;
    });

    it('detect 应正确匹配代码块', () => {
      const container = document.createElement('div');
      container.innerHTML = '<pre><code class="language-testlang">hello</code></pre>';

      registry.register({
        id: 'detect-test',
        name: 'Detect Test',
        codeBlockLanguages: ['testlang'],
        detect(c) { return c.querySelectorAll('code.language-testlang').length > 0; },
        async render(c, ctx) {},
      });

      const renderers = registry.getApplicable(container);
      expect(renderers.some(r => r.id === 'detect-test')).toBe(true);
    });

    it('detect 应正确返回空数组当无匹配时', () => {
      const container = document.createElement('div');
      container.innerHTML = '<pre><code class="language-nonexistent">foo</code></pre>';
      const renderers = registry.getApplicable(container);
      expect(renderers).toEqual([]);
    });
  });

  describe('registerStandalone — 独立文件渲染器', () => {
    it('应成功注册独立渲染器', () => {
      const initialCount = registry.getStandaloneAll().length;
      registry.registerStandalone({
        id: 'test-standalone',
        name: 'Test Standalone',
        filePattern: '\\.testfile$',
        async renderStandalone(content, ctx) {
          // noop
        },
      });
      expect(registry.getStandaloneAll().length).toBe(initialCount + 1);
    });

    it('缺少必要字段时不应注册', () => {
      const initialCount = registry.getStandaloneAll().length;
      registry.registerStandalone({ id: 'bad-standalone', name: 'Bad' });
      expect(registry.getStandaloneAll().length).toBe(initialCount);
    });

    it('getForFile 应正确匹配文件路径', () => {
      registry.registerStandalone({
        id: 'csv',
        name: 'CSV',
        filePattern: '\\.csv$',
        async renderStandalone(content, ctx) { /* noop */ },
      });
      const renderer = registry.getForFile('/path/to/data.csv');
      expect(renderer).not.toBeNull();
      expect(renderer.id).toBe('csv');
    });

    it('getForFile 应返回 null 当无匹配时', () => {
      const renderer = registry.getForFile('/path/to/file.unknown');
      expect(renderer).toBeNull();
    });

    it('filePattern 大小写不敏感', () => {
      registry.registerStandalone({
        id: 'case-test',
        name: 'Case Test',
        filePattern: '\\.CASE$',
        async renderStandalone(content, ctx) { /* noop */ },
      });
      expect(registry.getForFile('file.case')).not.toBeNull();
      expect(registry.getForFile('file.CASE')).not.toBeNull();
    });
  });

  describe('getById / has / unregister / clear', () => {
    it('getById 应能通过 ID 查找渲染器', () => {
      registry.register({
        id: 'find-me',
        name: 'Find Me',
        codeBlockLanguages: ['find'],
        detect(c) { return false; },
        async render(c, ctx) {},
      });
      expect(registry.getById('find-me')).not.toBeNull();
      expect(registry.getById('find-me').name).toBe('Find Me');
    });

    it('getById 应返回 null 当 ID 不存在', () => {
      expect(registry.getById('nonexistent')).toBeNull();
    });

    it('has 应正确判断渲染器是否存在', () => {
      registry.register({
        id: 'has-test',
        name: 'Has Test',
        codeBlockLanguages: ['has'],
        detect(c) { return false; },
        async render(c, ctx) {},
      });
      expect(registry.has('has-test')).toBe(true);
      expect(registry.has('nope')).toBe(false);
    });

    it('unregister 应成功注销渲染器', () => {
      registry.register({
        id: 'to-remove',
        name: 'To Remove',
        codeBlockLanguages: ['remove'],
        detect(c) { return false; },
        async render(c, ctx) {},
      });
      expect(registry.has('to-remove')).toBe(true);
      const result = registry.unregister('to-remove');
      expect(result).toBe(true);
      expect(registry.has('to-remove')).toBe(false);
    });

    it('unregister 应返回 false 当 ID 不存在', () => {
      expect(registry.unregister('nope')).toBe(false);
    });

    it('clear 应清空所有渲染器', () => {
      registry.register({
        id: 'c1',
        name: 'C1',
        codeBlockLanguages: ['c1'],
        detect(c) { return false; },
        async render(c, ctx) {},
      });
      registry.registerStandalone({
        id: 'c2',
        name: 'C2',
        filePattern: '\\.c2$',
        async renderStandalone(c, ctx) {},
      });
      registry.clear();
      expect(registry.getAll().length).toBe(0);
      expect(registry.getStandaloneAll().length).toBe(0);
    });
  });
});
