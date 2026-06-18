/**
 * parser.test.js — Markdown 解析器模块单元测试
 */
import { describe, it, expect } from 'vitest';
import { createParser, renderMarkdown, DIAGRAM_LANGS } from '../src/js/parser.js';

describe('Parser', () => {
  describe('DIAGRAM_LANGS', () => {
    it('应包含所有支持的图表语言', () => {
      expect(DIAGRAM_LANGS).toContain('mermaid');
      expect(DIAGRAM_LANGS).toContain('plantuml');
      expect(DIAGRAM_LANGS).toContain('dot');
      expect(DIAGRAM_LANGS).toContain('graphviz');
      expect(DIAGRAM_LANGS).toContain('d2');
      expect(DIAGRAM_LANGS).toContain('wavedrom');
      expect(DIAGRAM_LANGS).toContain('nomnoml');
      expect(DIAGRAM_LANGS).toContain('vega');
    });

    it('每个语言标签应为小写', () => {
      for (const lang of DIAGRAM_LANGS) {
        expect(lang).toBe(lang.toLowerCase());
      }
    });
  });

  describe('createParser', () => {
    it('应成功创建 markdown-it 实例', () => {
      const md = createParser();
      expect(md).toBeDefined();
      expect(typeof md.render).toBe('function');
    });

    it('应支持基本 Markdown 渲染', () => {
      const md = createParser();
      const html = renderMarkdown(md, '# Hello World');
      expect(html).toContain('<h1>Hello World</h1>');
    });

    it('应支持粗体和斜体', () => {
      const md = createParser();
      const html = renderMarkdown(md, '**bold** and *italic*');
      expect(html).toContain('<strong>bold</strong>');
      expect(html).toContain('<em>italic</em>');
    });

    it('应支持链接渲染', () => {
      const md = createParser();
      const html = renderMarkdown(md, '[AINote](https://github.com/openpeng/ainote)');
      expect(html).toContain('href="https://github.com/openpeng/ainote"');
      expect(html).toContain('>AINote<');
    });

    it('应支持 GitHub 风格任务列表', () => {
      const md = createParser();
      const html = renderMarkdown(md, '- [x] 已完成\n- [ ] 未完成');
      expect(html).toContain('checked');
    });

    it('应支持 Emoji', () => {
      const md = createParser();
      const html = renderMarkdown(md, ':smile:');
      expect(html).toContain('😄');
    });

    it('应支持脚注', () => {
      const md = createParser();
      const html = renderMarkdown(md, '文字[^1]\n\n[^1]: 脚注内容');
      expect(html).toContain('脚注内容');
    });

    it('应支持 KaTeX 行内公式', () => {
      const md = createParser();
      const html = renderMarkdown(md, '公式 $E = mc^2$');
      expect(html).toContain('katex');
    });

    it('应能处理空输入', () => {
      const md = createParser();
      const html = renderMarkdown(md, '');
      expect(html).toBe('');
    });

    it('应能处理纯文本（无 Markdown 语法）', () => {
      const md = createParser();
      const html = renderMarkdown(md, 'Hello World');
      expect(html).toContain('Hello World');
    });
  });

  describe('图表 Fence 保留', () => {
    it('Mermaid 代码块应保留 language-mermaid 类', () => {
      const md = createParser();
      const html = renderMarkdown(md, '```mermaid\ngraph TD\n    A-->B\n```');
      expect(html).toContain('language-mermaid');
      expect(html).toContain('graph TD');
    });

    it('PlantUML 代码块应保留 language-plantuml 类', () => {
      const md = createParser();
      const html = renderMarkdown(md, '```plantuml\n@startuml\nA -> B\n@enduml\n```');
      expect(html).toContain('language-plantuml');
    });

    it('D2 代码块应保留 language-d2 类', () => {
      const md = createParser();
      const html = renderMarkdown(md, '```d2\nx -> y\n```');
      expect(html).toContain('language-d2');
    });

    it('普通代码块不应被图表插件处理', () => {
      const md = createParser();
      const html = renderMarkdown(md, '```javascript\nconsole.log("hi");\n```');
      expect(html).toContain('language-javascript');
    });

    it('无语言标签的代码块应正常渲染', () => {
      const md = createParser();
      const html = renderMarkdown(md, '```\nplain text\n```');
      expect(html).toContain('plain text');
    });
  });

  describe('无 Shiki 高亮器', () => {
    it('不传递 Shiki 高亮器时解析器应正常工作', () => {
      const md = createParser(null);
      expect(md).toBeDefined();
      const html = renderMarkdown(md, '# Test\n\n```js\nconsole.log(1)\n```');
      expect(html).toContain('<h1>Test</h1>');
      expect(html).toContain('language-js');
    });
  });
});
