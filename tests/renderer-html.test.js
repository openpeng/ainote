/**
 * renderer-html.test.js — 扩展侧 HTML 渲染器（public/renderers/renderer-html.js）
 * 扩展脚本是 IIFE + 全局注册表，这里在同一 context 中求值，复现扩展的运行环境。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8');

vm.runInThisContext(read('public/renderers/renderer-registry.js'), { filename: 'renderer-registry.js' });
vm.runInThisContext(read('public/renderers/renderer-html.js'), { filename: 'renderer-html.js' });

/** 模拟页面：contentType + body 内容 */
function setPage(contentType, bodyHtml) {
  document.body.innerHTML = bodyHtml;
  Object.defineProperty(document, 'contentType', {
    configurable: true,
    get: () => contentType,
  });
}

describe('HTML 渲染器 (htmlview)', () => {
  beforeEach(() => {
    setPage('text/plain', '<pre>&lt;h1&gt;hi&lt;/h1&gt;</pre>');
  });

  it('应匹配 .html/.htm/.xhtml，大小写不敏感', () => {
    for (const p of ['/docs/report.html', '/docs/report.htm', '/docs/report.xhtml', '/docs/REPORT.HTML']) {
      const renderer = AINoteRenderers.getForFile(p);
      expect(renderer, p).not.toBeNull();
      expect(renderer.id).toBe('htmlview');
    }
  });

  it('不应匹配非 HTML 文件', () => {
    expect(AINoteRenderers.getForFile('/docs/report.md')).toBeNull();
    expect(AINoteRenderers.getForFile('/docs/report.txt')).toBeNull();
  });

  it('正常网页（text/html）不应被接管', () => {
    setPage('text/html', '<h1>真实网页</h1>');
    expect(AINoteRenderers.getForFile('/docs/report.html')).toBeNull();
  });

  it('源码页应渲染为沙箱 iframe，且不授予同源权限', async () => {
    const renderer = AINoteRenderers.getForFile('/docs/report.html');
    const html = '<!doctype html><html><body><h1>你好</h1></body></html>';

    await renderer.renderStandalone(html, { settings: { theme: 'dark' } });

    const frame = document.getElementById('ainote-html-preview');
    expect(frame).not.toBeNull();
    expect(frame.getAttribute('srcdoc')).toBe(html);

    const sandbox = frame.getAttribute('sandbox') || '';
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-same-origin');
    // 原始源码已被预览取代
    expect(document.querySelector('pre')).toBeNull();
  });

  it('内容为空时应抛出错误', async () => {
    const renderer = AINoteRenderers.getForFile('/docs/report.html');
    await expect(renderer.renderStandalone('   ', { settings: {} }))
      .rejects.toThrow('HTML 内容为空');
  });
});
