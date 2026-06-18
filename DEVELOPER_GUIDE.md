# AINote 开发者共建参考文档

> 面向贡献者的开发指南。覆盖渲染器开发、双端适配、测试、代码规范等全部共建流程。

---

## 目录

- [快速开始](#快速开始)
- [项目架构速览](#项目架构速览)
- [渲染器开发指南](#渲染器开发指南)
  - [代码块渲���器](#代码块渲染器)
  - [独立文件格式渲染器](#独立文件格式渲染器)
  - [完整开发示例：添加新图表引擎](#完整开发示例添加新图表引擎)
- [双端适配指南](#双端适配指南)
  - [Web 应用 vs Chrome 扩展对照表](#web-应用-vs-chrome-扩展对照表)
  - [Web 端开发步骤](#web-端开发步骤)
  - [Chrome 扩展端开发步骤](#chrome-扩展端开发步骤)
- [核心 API 参考](#核心-api-参考)
  - [RendererRegistry](#rendererregistry)
  - [RenderPipeline](#renderpipeline)
  - [Settings](#settings)
- [设置系统](#设置系统)
- [测试指南](#测试指南)
- [代码规范](#代码规范)
- [调试技巧](#调试技巧)
- [常见问题](#常见问题)

---

## 快速开始

```bash
# 1. 克隆仓库
git clone git@github.com:openpeng/ainote.git
cd ainote

# 2. 安装依赖 (Node.js >= 18)
npm install

# 3. 启动 Web 应用开发服务器
npm run dev          # → http://localhost:3000

# 4. 运行测试
npm test

# 5. 代码检查
npm run lint         # ESLint 检查
npm run format       # Prettier 格式化

# 6. 构建生产版本
npm run build        # → dist/
```

### 加载 Chrome 扩展开发

1. 打开 Chrome → `chrome://extensions/`
2. 开启「开发者模式」
3. 点击「加载已解压的扩展程序」→ 选择 `public/` 目录
4. 修改 `public/` 下文件后点击扩展卡片上的刷新按钮即可更新

---

## 项目架构速览

```
用户操作 (拖放文件 / 浏览 .md URL / 点击扩展按钮)
        │
        ▼
┌───────────────────────────────────────────────────────┐
│  编排器 (main.js / content.js)                         │
│  · 文件格式检测  · 设置加载  · 主题管理  · UI 初始化    │
└──────────┬────────────────────────────┬───────────────┘
           │                            │
    独立格式文件                     Markdown 文件
           │                            │
           ▼                            ▼
  registry.getForFile()         markdown-it 解析 → HTML
           │                            │
           ▼                            ▼
  renderer.renderStandalone()   pipeline.run(container)
           │                            │
           ▼                            ▼
    ┌──────────────────────────────────────────┐
    │        RendererRegistry (注册表)           │
    │  · _renderers: 代码块渲染器                │
    │  · _standaloneRenderers: 独立格式渲染器    │
    └──────────────────┬───────────────────────┘
                       │
          ┌────────────┼────────────┐
          ▼            ▼            ▼
     Mermaid      PlantUML       Code
     渲染器        渲染器         渲染器
          │            │            │
          └────────────┼────────────┘
                       ▼
              后处理 (复制按钮 + 缩放 + A11y)
                       │
                       ▼
                  用户看到渲染结果
```

> 完整架构图见 [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md)

### 两个入口文件

| | Web 应用 | Chrome 扩展 |
|---|---|---|
| 入口 | `src/js/main.js` | `public/content.js` |
| 模块系统 | ESM (`import`/`export`) | IIFE (`(function(){...})()`) |
| 构建 | Vite 打包 | 无需构建 (直接加载) |
| 依赖 | npm 包 | CDN + `public/lib/` 本地缓存 |

---

## 渲染器开发指南

AINote 支持两类渲染器：

| 类型 | 接口方法 | 触发条件 |
|------|----------|----------|
| **代码块渲染器** | `register({ detect, render })` | Markdown fence code block (` ```mermaid `) |
| **独立文件渲染器** | `registerStandalone({ renderStandalone })` | 完整文件 (`.ipynb`, `.csv`, `.geojson`) |

### 代码块渲染器

#### 接口定义

```typescript
interface CodeBlockRenderer {
  id: string;                    // 唯一标识，如 'mermaid'
  name: string;                  // 显示名���，如 'Mermaid 图表'
  codeBlockLanguages: string[];  // 匹配的 fence 语言标签，如 ['mermaid']

  // 以下仅 Chrome 扩展需要
  dependencies?: string[];       // CDN JS 依赖 URL
  cssDependencies?: string[];    // CDN CSS 依赖 URL

  /**
   * 检测容器中是否有需要渲染的代码块
   * @returns {boolean} 是否有匹配的代码块
   */
  detect(container: Element): boolean;

  /**
   * 执行渲染，将 <pre><code> 替换为图表/高亮结果
   * @param container - 包含 Markdown 内容的 DOM 容器
   * @param ctx - 渲染上下文 (settings, escapeHtml, showError, ...)
   */
  render(container: Element, ctx: RenderContext): Promise<void>;
}
```

#### 渲染上下文 (ctx)

```typescript
interface RenderContext {
  settings: object;              // 当前设置对象 { theme, fontSize, ... }
  escapeHtml(text: string): string;
  showError(pre: Element, langClass: string, errorMsg: string): void;
  container: Element;            // 目标渲染容器 (仅 Web 应用)
  shikiHighlighter?: object;     // Shiki 实例 (仅 Web 应用)
  getPlantUmlServerList?(): string[]; // PlantUML 服务器列表

  // 以下仅 Chrome 扩展
  loadScript?(src: string): Promise<void>;
  loadCSS?(href: string): Promise<void>;
  getLocalUrl?(src: string): string;
}
```

#### 最小实现模板 (Web 应用)

```javascript
// src/js/renderers/renderer-xxx.js
import registry from './renderer-registry.js';

registry.register({
  id: 'xxx',
  name: 'Xxx 图表',
  codeBlockLanguages: ['xxx'],

  detect(container) {
    return container.querySelectorAll('code.language-xxx').length > 0;
  },

  async render(container, ctx) {
    const blocks = container.querySelectorAll('code.language-xxx');
    for (const codeBlock of blocks) {
      const pre = codeBlock.closest('pre');
      if (!pre) continue;

      try {
        const wrapper = document.createElement('div');
        wrapper.className = 'xxx-chart';
        // ... 渲染逻辑 ...
        pre.parentNode.replaceChild(wrapper, pre);
      } catch (err) {
        console.warn('[AINote] Xxx 渲染失败:', err);
        if (ctx.showError) {
          ctx.showError(pre, 'Xxx', err.message || String(err));
        } else {
          pre.classList.add('ainote-render-error');
        }
      }
    }
  },
});
```

### 独立文件格式渲染器

#### 接口定义

```typescript
interface StandaloneRenderer {
  id: string;                    // 唯一标识，如 'csv'
  name: string;                  // 显示名称，如 'CSV 表格'
  filePattern: string;           // 正则字符串匹配文件名，如 '\\.csv$'

  // 仅 Chrome 扩展需要
  dependencies?: string[];
  cssDependencies?: string[];

  /**
   * 渲染完整文件内容
   * @param rawContent - 文件原始文本
   * @param ctx - 渲染上下文
   */
  renderStandalone(rawContent: string, ctx: RenderContext): Promise<void>;
}
```

#### 最小实现模板

```javascript
// src/js/renderers/renderer-xxx.js
import registry from './renderer-registry.js';

registry.registerStandalone({
  id: 'xxx',
  name: 'Xxx 文件',
  filePattern: '\\.xxx$',

  async renderStandalone(rawContent, ctx) {
    const container = ctx.container || document.body;
    // ... 解析 rawContent 并渲染 ...
    container.innerHTML = renderedHTML;
  },
});
```

---

### 完整开发示例：添加新图表引擎

假设你要添加一个名为 **「ECharts」** 的图表渲染器。

#### Step 1: 安装依赖 (仅 Web 应用)

```bash
npm install echarts
```

#### Step 2: 创建 Web 端渲染器

创建 `src/js/renderers/renderer-echarts.js`:

```javascript
/**
 * ECharts 图表渲染器
 */
import * as echarts from 'echarts';
import registry from './renderer-registry.js';

registry.register({
  id: 'echarts',
  name: 'ECharts 图表',
  codeBlockLanguages: ['echarts', 'echart'],

  detect(container) {
    return container.querySelectorAll(
      'code.language-echarts, code.language-echart'
    ).length > 0;
  },

  async render(container, ctx) {
    const blocks = container.querySelectorAll(
      'code.language-echarts, code.language-echart'
    );

    for (const codeBlock of blocks) {
      const pre = codeBlock.closest('pre');
      if (!pre) continue;

      try {
        const option = JSON.parse(codeBlock.textContent);

        // 创建图表容器
        const wrapper = document.createElement('div');
        wrapper.className = 'echarts-chart';
        wrapper.style.cssText =
          'width:100%;height:400px;margin:16px 0;';

        pre.parentNode.replaceChild(wrapper, pre);

        // 初始化 ECharts
        const chart = echarts.init(wrapper);
        chart.setOption(option);

        // 响应式处理
        const ro = new ResizeObserver(() => chart.resize());
        ro.observe(wrapper);
      } catch (err) {
        console.warn('[AINote] ECharts 渲染失败:', err);
        if (ctx.showError) {
          ctx.showError(pre, 'ECharts', err.message || String(err));
        }
      }
    }
  },
});
```

#### Step 3: 注册到 Web 应用

**a) 在 `src/js/parser.js` 中添加语言标签:**

```javascript
const DIAGRAM_LANGS = [
  'mermaid', 'plantuml', /* ... */
  'echarts',  // 新增
];
```

**b) 在 `src/js/main.js` 中导入渲染器:**

```javascript
import './renderers/renderer-echarts.js';
```

**c) 在 `src/css/style.css` 中添加样式:**

```css
.echarts-chart {
  display: flex;
  justify-content: center;
  margin: 16px 0;
  padding: 16px;
  background: var(--bg-code);
}
```

#### Step 4: 创建 Chrome 扩展端渲染器

创建 `public/renderers/renderer-echarts.js`:

```javascript
// ========== ECharts 图表渲染器 ==========
(function() {
  'use strict';

  AINoteRenderers.register({
    id: 'echarts',
    name: 'ECharts 图表',
    codeBlockLanguages: ['echarts', 'echart'],
    dependencies: [
      'https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js',
    ],

    detect: function(container) {
      return container.querySelectorAll(
        'code.language-echarts, code.language-echart'
      ).length > 0;
    },

    render: async function(container, ctx) {
      var blocks = container.querySelectorAll(
        'code.language-echarts, code.language-echart'
      );
      for (var i = 0; i < blocks.length; i++) {
        var pre = blocks[i].closest('pre');
        if (!pre) continue;

        try {
          var option = JSON.parse(blocks[i].textContent);
          var wrapper = document.createElement('div');
          wrapper.className = 'echarts-chart';
          wrapper.style.cssText =
            'width:100%;height:400px;margin:16px 0;';
          pre.parentNode.replaceChild(wrapper, pre);

          var chart = echarts.init(wrapper);
          chart.setOption(option);
        } catch (err) {
          ctx.showError(pre, 'ECharts', err.message || String(err));
        }
      }
    },
  });
})();
```

#### Step 5: 注册到 Chrome 扩展

**a) 在 `public/manifest.json` 中添加 (在 `content.js` 之前):**

```json
"js": [
    "renderers/renderer-registry.js",
    "renderers/render-pipeline.js",
    "renderers/renderer-echarts.js",   // 新增
    "..."
]
```

**b) 在 `public/content.js` 的 `CDN_MAPPINGS` 中添加 CDN 映射:**

```javascript
const CDN_MAPPINGS = [
  // ...
  [/echarts@[\d.]+.*echarts\.min\.js/, 'echarts.min.js'],
];
```

**c) 将 CDN 库文件放入 `public/lib/echarts.min.js`**

#### Step 6: 验证

```bash
# Web 应用
npm test
npm run dev
# → 打开 http://localhost:3000，拖放测试 .md 文件

# Chrome 扩展
# → 重新加载扩展 → 浏览测试 .md 文件
```

---

## 双端适配指南

### Web 应用 vs Chrome 扩展对照表

| 方面 | Web 应用 (`src/`) | Chrome 扩展 (`public/`) |
|------|-------------------|------------------------|
| 模块规范 | ESM `import`/`export` | IIFE `(function(){})()` |
| 变量声明 | `const` / `let` | `var` |
| 循环风格 | `for...of` | `for (var i=0; i<arr.length; i++)` |
| 注册方式 | `registry.register(...)` | `AINoteRenderers.register(...)` |
| 管线调用 | `pipeline.run(container, ctx)` | `AINotePipeline.run(container, ctx)` |
| 依赖管理 | npm 自动处理 | CDN URL + 本地 `public/lib/` |
| 文件头注释 | `/** 描述 */` | `// ========== 标题 ==========` |
| 设置存储 | `localStorage` (Settings class) | `chrome.storage.sync` |
| 代码高亮 | Shiki (npm) | Highlight.js (CDN + 本地) |

### Web 端开发步骤

```
1. 安装 npm 包         → npm install xxx
2. 创建渲染器文件        → src/js/renderers/renderer-xxx.js
3. 在 main.js 中 import → import './renderers/renderer-xxx.js'
4. 在 parser.js 添加语言 → DIAGRAM_LANGS.push('xxx')
5. 添加 CSS              → src/css/style.css
6. 添加文件扩展名        → main.js 的 FORMAT_MAP (独立格式)
7. 更新 index.html       → accept 属性 (独立格式)
8. 运行测试              → npm test
```

### Chrome 扩展端开发步骤

```
1. 创建渲染器文件               → public/renderers/renderer-xxx.js
2. 在 manifest.json 注册         → content_scripts[0].js[] 添加
3. 在 content.js 添加 CDN 映射    → CDN_MAPPINGS 数组
4. 下载并放入本地库文件          → public/lib/xxx.min.js
5. 重载扩展                     → chrome://extensions/ 刷新
6. 测试                         → 浏览对应的 .md 文件
```

---

## 核心 API 参考

### RendererRegistry

渲染器注册表 (单例)，位于 `src/js/renderers/renderer-registry.js`。

```javascript
import registry from './renderers/renderer-registry.js';
```

#### 方法

| 方法 | 参数 | 返回 | 说明 |
|------|------|------|------|
| `register(meta)` | `CodeBlockRenderer` | `void` | 注册代码块渲染器 |
| `registerStandalone(meta)` | `StandaloneRenderer` | `void` | 注册独立格式渲染器 |
| `getApplicable(container)` | `Element` | `Array` | 获取适用于容器的所有渲染器 |
| `getForFile(pathname)` | `string` | `Object\|null` | 根据文件名匹配独立渲染器 |
| `getById(id)` | `string` | `Object\|null` | 按 ID 查找渲染器 |
| `has(id)` | `string` | `boolean` | 检查渲染器是否已注册 |
| `unregister(id)` | `string` | `boolean` | 注销代码块渲染器 |
| `unregisterStandalone(id)` | `string` | `boolean` | 注销独立格式渲染器 |
| `clear()` | - | `void` | 清空所有渲染器 (用于测试) |
| `getAll()` | - | `Array` | 获取所有代码块渲染器副本 |
| `getStandaloneAll()` | - | `Array` | 获取所有独立渲染器副本 |

#### 注册校验

`register()` 要求 `meta` 包含: `id`, `name`, `detect`, `render` — 缺一不可。

`registerStandalone()` 要求 `meta` 包含: `id`, `name`, `filePattern`, `renderStandalone`。

### RenderPipeline

渲染管道 (单例)，位于 `src/js/renderers/render-pipeline.js`。

```javascript
import pipeline from './renderers/render-pipeline.js';

const result = await pipeline.run(container, ctx);
// result = { success: ['mermaid', 'code'], failed: ['plantuml'] }
```

执行顺序：
1. 调用 `registry.getApplicable(container)` 获取适用渲染器列表
2. **顺序**执行每个渲染器的 `render()` 方法
3. 每个渲染器独立 try-catch，失败不影响后续
4. 返回 `{ success: string[], failed: string[] }`

### Settings

设置管理器，位于 `src/js/settings.js`。Web 应用使用 `localStorage`，Chrome 扩展使用 `chrome.storage.sync`。

#### Web 应用 API

```javascript
import settings, { DEFAULTS } from './settings.js';

// 读取单个值
settings.get('theme');  // → 'light'

// 设置单个值
settings.set('fontSize', 18);

// 批量更新
settings.update({ theme: 'dark', fontSize: 20 });

// 恢复默认值
settings.reset();

// 获取全部设置
settings.getAll();

// 监听变更
settings.onChange((change, allData) => {
  // set() 时: change = { key: 'theme', value: 'dark' }
  // update() 时: change = { theme: 'dark' }
  // reset() 时: change = 完整数据对象
});
```

#### 默认值 (DEFAULTS)

| 键 | 默认值 | 说明 |
|----|--------|------|
| `autoRender` | `true` | Web 应用初始化时自动渲染示例 |
| `theme` | `'light'` | 界面主题 |
| `mdTheme` | `'orange'` | Markdown 内容主题 (6 种) |
| `fontSize` | `16` | 正文字号 |
| `lineNumbers` | `true` | 代码块行号 |
| `editorMode` | `false` | 编辑器模式 |
| `plantUmlServer` | `'auto'` | PlantUML 服务器选择 |
| `plantUmlCustomServer` | `''` | 自定义 PlantUML 服务器地址 |

#### 可用的 MD 内容主题

| id | 名称 | 说明 |
|----|------|------|
| `orange` | 橙黄醒目 | 默认高对比度主题 |
| `dracula` | Dracula | 经典暗色代码主题 |
| `nord` | Nord | 蓝灰冷色调 |
| `gruvbox` | Gruvbox | 复古暖色调 |
| `catppuccin` | Catppuccin | 柔和粉彩 |
| `tokyonight` | Tokyo Night | 霓虹城市风格 |

---

## 测试指南

### 运行测试

```bash
npm test              # 运行所有测试 (单次)
npm run test:watch    # 监听模式 (开发时使用)
npm run test:coverage # 生成覆盖率报告
```

### 测试文件组织

```
tests/
├── settings.test.js           # Settings 模块 (10 tests)
├── renderer-registry.test.js  # RendererRegistry 模块 (15 tests)
├── render-pipeline.test.js    # RenderPipeline 模块 (4 tests)
└── parser.test.js             # Parser 模块 (18 tests)
```

### 编写新测试

```javascript
// tests/my-module.test.js
import { describe, it, expect, vi } from 'vitest';
import myModule from '../src/js/my-module.js';

describe('MyModule', () => {
  it('should do something', () => {
    const result = myModule.doSomething();
    expect(result).toBe('expected');
  });

  it('should handle errors gracefully', () => {
    expect(() => myModule.badInput(null)).not.toThrow();
  });
});
```

### 测试覆盖率目标

- 核心模块 (Settings, Registry, Pipeline, Parser): **> 80%**
- UI 组件: 通过集成测试覆盖
- 渲染器: 通过 E2E 测试覆盖 (未来)

---

## 代码规范

### 通用规范

- **容错优先**: 单个渲染器失败不影响其他渲染器
- **SVG 响应式**: 渲染 SVG 后设置 `max-width: 100%` 和 `height: auto`
- **无障碍**: SVG 图表添加 `role="img"` + `aria-label`，按钮添加 `aria-label`
- **主题感知**: 渲染输出适配 `ctx.settings.theme`
- **日志前缀**: 统一使用 `[AINote]` 前缀

### Web 应用 (`src/`) 规范

```javascript
/**
 * 文件头使用 JSDoc 风格注释
 */
import { something } from './module.js';

const myVar = 'value';      // 使用 const/let
for (const item of items) {  // 使用 for...of
  // ...
}
```

### Chrome 扩展 (`public/`) 规范

```javascript
// ========== 文件头使用分隔线注释 ==========
(function() {
  'use strict';

  var myVar = 'value';       // 使用 var
  for (var i = 0; i < arr.length; i++) {  // 使用经典 for 循环
    // ...
  }
})();
```

### Git 提交规范

使用 [Conventional Commits](https://www.conventionalcommits.org/) 格式:

```
feat: 添加 ECharts 图表渲染器
fix: 修复编辑器模式二次切换报错
docs: 更新开发文档
test: 添加 parser 模块单元测试
refactor: 重构渲染管线调度逻辑
```

---

## 调试技巧

### Web 应用

```bash
npm run dev    # → http://localhost:3000
```

控制台日志输出 (含 `[AINote]` 前缀):
```
[AINote] Shiki 高亮器已加载
[AINote] 渲染完成，成功: mermaid, code, plantuml
[AINote] 部分渲染器失败: graphviz
```

### Chrome 扩展

1. 打开任意 `.md` 文件
2. F12 → Console 查看 `[AINote]` 日志
3. F12 → Sources → Content scripts → 设置断点调试

### 常见问题排查

| 问题 | 原因 | 解决方法 |
|------|------|----------|
| 扩展无法加载 | `manifest.json` 格式或路径错误 | 检查 JSON 语法和 `content_scripts.js[]` |
| 渲染器找不到代码块 | 语言标签不匹配 | 检查 `DIAGRAM_LANGS` ↔ `codeBlockLanguages` 是否一致 |
| 图表不显示 | SVG 尺寸问题 | 添加 `svg.style.maxWidth = '100%'` |
| 构建失败 | Rolldown 不兼容的配置 | `manualChunks` 必须使用函数形式 |
| CDN 库加载失败 | 网络/防火墙限制 | 确保 `public/lib/` 中有本地副本 |
| lint 报错 | 代码风格不符 | 运行 `npm run lint:fix` 自动修复 |

---

## 相关文档

| 文档 | 说明 |
|------|------|
| [`README.md`](../README.md) | 项目介绍和功能特性 |
| [`CONTRIBUTING.md`](../CONTRIBUTING.md) | 原始贡献指南 |
| [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) | 插件系统架构图 (Mermaid) |
| [`docs/test-ainote.md`](./test-ainote.md) | 渲染测试用 Markdown |

---

> 如有疑问，欢迎在 [Issues](https://github.com/openpeng/ainote/issues) 中提出。
