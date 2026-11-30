// AINote 内容脚本 - 编排器
// 负责: 文件检测、配置管理、工具栏、快捷键、编辑器模式
// 渲染逻辑已拆分到 renderers/ 目录下的独立插件中
(function() {
  'use strict';

  // ========== 获取当前 Tab ID ==========
  let _tabIdPromise = null;
  function getTabId() {
    if (!_tabIdPromise) {
      _tabIdPromise = new Promise((resolve) => {
        if (typeof chrome !== 'undefined' && chrome.runtime) {
          chrome.runtime.sendMessage({ action: 'getTabId' }, (response) => {
            resolve(response?.tabId || null);
          });
        } else {
          resolve(null);
        }
      });
    }
    return _tabIdPromise;
  }

  // ========== 辅助函数 ==========
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // 共享按钮创建工具函数
  function mkBtn(id, text, color, onClick) {
    const btn = document.createElement('button');
    btn.id = id;
    btn.textContent = text;
    btn.style.cssText = 'padding:8px 16px;border:none;border-radius:6px;background:' + color + ';color:#fff;font-size:14px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.3);white-space:nowrap;';
    btn.addEventListener('click', onClick);
    return btn;
  }

  let originalContent = null;
  let originalBodyStyle = null;   // 独立格式渲染会改写 body 内联样式，恢复时要还原
  let bodyStyleCaptured = false;  // 是否已捕获 body 样式（null 也是合法值）
  let isRendered = false;
  let currentMarkdownText = ''; // 保存当前 Markdown 文本（用于编辑器模式）
  // 扩展环境下设置异步加载，只有读回 chrome.storage 后才允许自动渲染，
  // 否则用户关掉的「自动渲染」会在初始化瞬间被默认值绕过
  let settingsReady = typeof chrome === 'undefined' || !chrome.storage;
  let settings = {
    autoRender: true,
    theme: 'orange',
    fontSize: 16,
    lineNumbers: true,
    editorMode: false,
    // PlantUML 服务器配置
    plantUmlServer: 'auto',
    plantUmlCustomServer: ''
  };

  // PlantUML 服务器列表
  const PLANTUML_SERVERS = {
    official: 'https://www.plantuml.com/plantuml',
    mirror_cn: ''
  };

  // 根据设置获取待尝试的服务器列表
  function getPlantUmlServerList() {
    const servers = [];
    switch (settings.plantUmlServer) {
      case 'official':
        servers.push(PLANTUML_SERVERS.official);
        break;
      case 'custom':
        if (settings.plantUmlCustomServer) {
          servers.push(settings.plantUmlCustomServer.replace(/\/+$/, ''));
        }
        servers.push(PLANTUML_SERVERS.official);
        break;
      case 'auto':
      default:
        servers.push(PLANTUML_SERVERS.official);
        if (settings.plantUmlCustomServer) {
          servers.push(settings.plantUmlCustomServer.replace(/\/+$/, ''));
        }
        break;
    }
    return [...new Set(servers)];
  }

  // ========== 配置加载 ==========
  if (typeof chrome !== 'undefined' && chrome.storage) {
    chrome.storage.sync.get({
      autoRender: true,
      theme: 'orange',
      fontSize: 16,
      lineNumbers: true,
      editorMode: false
    }, (items) => {
      settings = { ...settings, ...items };
      settingsReady = true;
      if (isMdFile()) {
        addToolbar();
      } else if (isDrawioFile()) {
        renderDrawio();
      } else if (detectStandaloneFormat()) {
        initStandaloneRenderer();
      }
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'render') {
        if (isDrawioFile()) {
          renderDrawio();
        } else if (detectStandaloneFormat()) {
          renderStandaloneFormat();
        } else if (isLiveHtmlPage()) {
          // 正常网页不接管，避免页面被 Markdown 覆盖
          sendResponse({ status: '当前是网页，无需渲染' });
          return true;
        } else {
          renderMarkdown();
        }
        sendResponse({ status: '渲染完成' });
      } else if (message.action === 'reset') {
        resetPage();
        sendResponse({ status: '已恢复原始页面' });
      } else if (message.action === 'exportPDF') {
        exportToPDF();
        sendResponse({ status: '正在导出 PDF...' });
      } else if (message.action === 'toggleEditor') {
        toggleEditorMode();
        sendResponse({ status: settings.editorMode ? '已进入编辑器模式' : '已退出编辑器模式' });
      } else if (message.action === 'updateSettings') {
        settings = { ...settings, ...message.settings };
        if (isRendered) {
          applySettings();
        }
      }
      return true;
    });
  } else {
    if (isMdFile()) {
      renderMarkdown();
    } else if (detectStandaloneFormat()) {
      initStandaloneRenderer();
    }
  }

  // ========== MD 文件检测 ==========
  // 策略：只在原始文本页上触发，如果页面已有渲染好的 Markdown 则跳过
  function isMdFile() {
    var url = window.location.href;
    var path = window.location.pathname;
    var isMdPath = path.endsWith('.md') || path.endsWith('.markdown');

    if (!isMdPath) return false;

    // 页面已有渲染好的 Markdown 内容 → 跳过（GitHub/GitLab/Gitea/内网 等）
    if (hasRenderedMarkdown()) return false;

    // 原始文本页 → 检测并渲染
    return true;
  }

  // 检测页面是否已有渲染好的 Markdown 内容
  function hasRenderedMarkdown() {
    // GitHub blob 页面的渲染容器
    if (document.querySelector('article.markdown-body')) return true;
    // GitLab blob 页面的渲染容器
    if (document.querySelector('.file-content .md, .readme-holder, .blob-viewer')) return true;
    // Gitea/Gogs 渲染容器
    if (document.querySelector('.markup, .file-view.markdown')) return true;
    // 通用：页面中已有非 pre 标签的 h1-h6 标题（说明已被渲染）
    var headings = document.querySelectorAll('h1, h2, h3');
    for (var i = 0; i < headings.length; i++) {
      if (!headings[i].closest('pre') && !headings[i].closest('#ainote-rendered')) {
        return true;
      }
    }
    return false;
  }

  // 检测是否为 blob 页面（平台已渲染 MD，可跳转到 raw）
  function isBlobMdPage() {
    var path = window.location.pathname;
    var isMdPath = path.endsWith('.md') || path.endsWith('.markdown');
    if (!isMdPath) return false;
    return hasRenderedMarkdown();
  }

  // .html/.htm 正常网页：不允许被当成 Markdown 内容替换
  function isLiveHtmlPage() {
    if (!/\.x?html?$/i.test(window.location.pathname)) return false;
    return !detectStandaloneFormat();
  }

  // 将 blob URL 转换为 raw URL
  function getRawUrl() {
    var url = window.location.href.split('#')[0]; // 去掉现有 hash
    var path = window.location.pathname;

    // GitHub: github.com/user/repo/blob/branch/path → raw.githubusercontent.com/user/repo/refs/heads/branch/path
    if (url.indexOf('github.com') !== -1) {
      return url.replace(/github\.com\/([^\/]+)\/([^\/]+)\/blob\//, 'raw.githubusercontent.com/$1/$2/refs/heads/');
    }

    // GitLab / Gitea / Gogs: .../blob/branch/path → .../raw/branch/path
    if (path.indexOf('/blob/') !== -1) {
      return url.replace('/blob/', '/raw/');
    }

    // Gitea: .../src/branch/path → .../raw/branch/path
    if (path.indexOf('/src/') !== -1) {
      return url.replace('/src/', '/raw/');
    }

    return '';
  }

  // ========== 独立文件格式检测 ==========
  // 通过渲染器注册表中的 filePattern 匹配当前 URL
  let _standaloneRenderer = null;
  function detectStandaloneFormat() {
    if (_standaloneRenderer) return _standaloneRenderer;
    _standaloneRenderer = AINoteRenderers.getForFile(window.location.pathname);
    return _standaloneRenderer;
  }

  function getStandaloneContent() {
    const preEl = document.querySelector('pre');
    if (preEl) return preEl.textContent || '';
    return document.body.innerText || '';
  }

  // 独立格式入口：声明 autoRender 的渲染器（如 HTML）直接渲染，其余先给工具栏
  function initStandaloneRenderer() {
    const renderer = detectStandaloneFormat();
    if (!renderer) return;
    if (renderer.autoRender && settings.autoRender && settingsReady) {
      renderStandaloneFormat();
    } else {
      addStandaloneToolbar();
    }
  }

  // 恢复独立格式渲染前的页面内容与 body 样式
  function restoreStandalonePage() {
    document.body.innerHTML = originalContent || '';
    if (originalBodyStyle) {
      document.body.setAttribute('style', originalBodyStyle);
    } else {
      document.body.removeAttribute('style');
    }
    originalBodyStyle = null;
    bodyStyleCaptured = false;
  }

  // 重建独立格式工具栏：innerHTML 快照里的按钮没有事件监听，必须先移除再新建
  function rebuildStandaloneToolbar() {
    if (!detectStandaloneFormat()) return;
    const staleToolbar = document.getElementById('ainote-toolbar');
    if (staleToolbar) staleToolbar.remove();
    addStandaloneToolbar();
  }

  // ========== 独立文件格式渲染 ==========
  let _standaloneRendering = false;

  async function renderStandaloneFormat() {
    if (isRendered || _standaloneRendering) return;
    const renderer = detectStandaloneFormat();
    if (!renderer) return;

    const rawContent = getStandaloneContent();
    if (!rawContent) return;

    _standaloneRendering = true;
    originalContent = document.body.innerHTML;
    originalBodyStyle = document.body.getAttribute('style');
    bodyStyleCaptured = true;

    // 显示加载提示
    document.body.innerHTML = `
      <div id="ainote-loading" style="
        display: flex; justify-content: center; align-items: center;
        height: 100vh; font-family: sans-serif; color: #666;
      ">📦 AINote 正在渲染 ${renderer.name}...</div>
    `;

    try {
      // 加载渲染器依赖
      const ctx = createRenderContext();
      const deps = renderer.dependencies || [];
      const cssDeps = renderer.cssDependencies || [];

      // 并行加载 CSS 和 JS
      await Promise.all(cssDeps.map(href =>
        loadCSS(href).catch(e => console.warn('CSS 加载失败:', href, e))
      ));
      await Promise.all(deps.map(src =>
        loadScript(src).catch(e => console.warn('JS 加载失败:', src, e))
      ));

      // 调用渲染器的 renderStandalone 方法
      if (typeof renderer.renderStandalone === 'function') {
        await renderer.renderStandalone(rawContent, ctx);
      } else {
        throw new Error('渲染器缺少 renderStandalone 方法');
      }

      isRendered = true;
      // 渲染会重写 body，工具栏需重新挂载
      if (!document.getElementById('ainote-toolbar')) addStandaloneToolbar();
      updateToolbarState();

    } catch (err) {
      console.error('AINote 独立格式渲染失败:', err);
      restoreStandalonePage();
      rebuildStandaloneToolbar();
      alert(`AINote 渲染失败: ${err.message}`);
    } finally {
      _standaloneRendering = false;
    }
  }

  // ========== 独立文件格式工具栏 ==========
  function addStandaloneToolbar() {
    if (document.getElementById('ainote-toolbar')) return;

    const renderer = detectStandaloneFormat();
    const name = renderer ? renderer.name : '文件';

    const bar = document.createElement('div');
    bar.id = 'ainote-toolbar';
    bar.style.cssText = 'position:fixed;bottom:20px;right:20px;display:flex;gap:8px;z-index:999999;';

    const btnRender = mkBtn('ainote-btn-render', '📦 渲染 ' + name, '#1a73e8', () => renderStandaloneFormat());
    const btnReset  = mkBtn('ainote-btn-reset', '🔙 恢复', '#ea4335', () => resetPage());

    bar.appendChild(btnRender);
    bar.appendChild(btnReset);
    document.body.appendChild(bar);

    updateToolbarState();
  }

  // ========== Blob 页面工具栏（跳转 raw 渲染）==========
  function addBlobToolbar() {
    if (document.getElementById('ainote-toolbar')) return;

    var rawUrl = getRawUrl();
    if (!rawUrl) return;

    var bar = document.createElement('div');
    bar.id = 'ainote-toolbar';
    bar.style.cssText = 'position:fixed;bottom:20px;right:20px;display:flex;gap:8px;z-index:999999;';

    var btn = document.createElement('button');
    btn.id = 'ainote-btn-raw-render';
    btn.textContent = '📝 AINote 渲染';
    btn.title = '跳转到原始文本页面并用 AINote 渲染';
    btn.style.cssText = 'padding:8px 16px;border:none;border-radius:6px;background:#7c3aed;color:#fff;font-size:14px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.3);white-space:nowrap;';
    btn.addEventListener('click', function() {
      window.location.href = rawUrl + '#ainote-render';
    });

    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  // ========== drawio 文件检测 ==========
  function isDrawioFile() {
    const path = window.location.pathname;
    if (path.endsWith('.drawio') || path.endsWith('.dio')) return true;
    const url = window.location.href;
    if (url.includes('/raw/') && (path.includes('.drawio') || path.includes('.dio'))) return true;
    return false;
  }

  // ========== 获取 Markdown 内容 ==========
  function getMarkdownContent() {
    const blobCodes = document.querySelectorAll('.blob-code-content');
    if (blobCodes.length > 0) {
      return Array.from(blobCodes).map(el => el.textContent).join('\n');
    }

    const readme = document.querySelector('article.markdown-body');
    if (readme) {
      return readme.innerText || readme.textContent;
    }

    const glReadme = document.querySelector('.md');
    if (glReadme) {
      return glReadme.innerText || glReadme.textContent;
    }

    const pre = document.querySelector('pre');
    if (pre) {
      return pre.textContent;
    }

    return document.body.innerText;
  }

  // ========== 动态加载资源 ==========
  // CDN URL → 本地文件路径映射
  const CDN_MAPPINGS = [
    [/markdown-it@[\d.]+.*markdown-it\.min\.js/, 'markdown-it.min.js'],
    [/mermaid@[\d.]+.*mermaid\.min\.js/, 'mermaid.min.js'],
    [/katex@[\d.]+.*katex\.min\.js/, 'katex.min.js'],
    [/katex@[\d.]+.*katex\.min\.css/, 'katex.min.css'],
    [/pako@[\d.]+.*pako\.min\.js/, 'pako.min.js'],
    [/viz\.js@[\d.]+.*\/viz\.js/, 'viz.min.js'],
    [/viz\.js@[\d.]+.*lite\.render\.js/, 'full.render.min.js'],
    [/viz\.js@[\d.]+.*full\.render\.min\.js/, 'full.render.min.js'],
    [/highlight\.js@[\d.]+.*\/lib\/core\.min\.js/, 'highlight.min.js'],
    [/highlight\.js@[\d.]+.*\/lib\/languages\/(\w+)\.min\.js/, 'languages/$1.min.js'],
    [/highlight\.js@[\d.]+.*\/styles\/([\w-]+)\.min\.css/, 'styles/$1.min.css'],
  ];

  function getLocalFileName(src) {
    for (const [pattern, local] of CDN_MAPPINGS) {
      const match = src.match(pattern);
      if (match) {
        return 'lib/' + local.replace(/\$(\d+)/g, (_, n) => match[parseInt(n)] || '');
      }
    }
    return null;
  }

  function getLocalUrl(src) {
    if (!getLocalFileName(src)) return src;
    if (typeof chrome === 'undefined' || !chrome.runtime) return src;
    return chrome.runtime.getURL(getLocalFileName(src));
  }

  async function loadScript(src) {
    const localFile = getLocalFileName(src);
    if (localFile && typeof chrome !== 'undefined') {
      const url = chrome.runtime.getURL(localFile);
      try {
        await import(url);
        return;
      } catch (e) {
        console.warn('AINote import() 失败，改用间接 eval:', localFile);
      }
      try {
        const resp = await fetch(url);
        const code = await resp.text();
        (0, eval)(code);
        return;
      } catch (e2) {
        console.warn('AINote eval 也失败，降级到 DOM 加载:', localFile, e2);
      }
    }
    const url = getLocalUrl(src);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function loadCSS(href) {
    return new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = getLocalUrl(href);
      link.onload = resolve;
      link.onerror = reject;
      document.head.appendChild(link);
    });
  }

  // ========== 渲染错误提示（供渲染器插件使用） ==========
  function showRenderError(pre, langClass, errorMsg) {
    const code = pre.querySelector('code')?.textContent || '';
    const isDark = settings.theme === 'dark';

    const wrapper = document.createElement('div');
    wrapper.className = 'ainote-render-error';
    wrapper.style.cssText = `
      margin: 16px 0;
      border: 1px solid #d73a49;
      border-radius: 8px;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    `;

    wrapper.innerHTML = `
      <div style="
        background: #d73a49;
        color: #fff;
        padding: 8px 16px;
        font-size: 13px;
        font-weight: 600;
      ">⚠️ ${langClass} 渲染失败</div>
      <div style="
        padding: 12px 16px;
        background: ${isDark ? '#1b1b2f' : '#fff8f5'};
        color: ${isDark ? '#e1e4e8' : '#24292f'};
        font-size: 13px;
      ">
        <div style="margin-bottom: 12px; word-break: break-word;">
          <strong>错误原因：</strong><span style="color:#d73a49;">${escapeHtml(errorMsg)}</span>
        </div>
        <details style="cursor: pointer;">
          <summary style="color: ${isDark ? '#8b949e' : '#586069'}; margin-bottom: 8px; user-select: none;">
            查看原始代码
          </summary>
          <pre style="
            background: ${isDark ? '#0d1117' : '#f6f8fa'};
            padding: 12px;
            border-radius: 6px;
            overflow: auto;
            max-height: 300px;
            margin: 0;
          "><code>${escapeHtml(code)}</code></pre>
        </details>
      </div>
    `;

    pre.parentNode.replaceChild(wrapper, pre);
  }

  // ========== 构建渲染上下文 ==========
  function createRenderContext() {
    return {
      settings: settings,
      escapeHtml: escapeHtml,
      loadScript: loadScript,
      loadCSS: loadCSS,
      getLocalUrl: getLocalUrl,
      getPlantUmlServerList: getPlantUmlServerList,
      showError: function(pre, langClass, errorMsg) {
        showRenderError(pre, langClass, errorMsg);
      }
    };
  }

  // ========== SVG 显示修复 ==========
  function fixSvgDisplay(container) {
    const svgs = container.querySelectorAll('svg');
    svgs.forEach(svg => {
      if (!svg.hasAttribute('width') && !svg.style.width) {
        svg.style.maxWidth = '100%';
        svg.style.height = 'auto';
      }
      svg.removeAttribute('height');
    });
  }

  // ========== 主渲染函数（编排器入口）==========
  async function renderMarkdown() {
    if (isRendered) return;
    if (isLiveHtmlPage()) return; // 正常网页不做 Markdown 渲染

    const mdText = getMarkdownContent();
    if (!mdText) return;

    currentMarkdownText = mdText;
    originalContent = document.body.innerHTML;

    // 显示加载提示
    document.body.innerHTML = `
      <div id="ainote-loading" style="
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100vh;
        font-family: sans-serif;
        color: #666;
      ">📝 AINote 正在渲染...</div>
    `;

    try {
      // 加载 markdown-it（基础库，所有 MD 渲染都需要）
      if (typeof markdownit === 'undefined') {
        await loadScript('https://cdn.jsdelivr.net/npm/markdown-it@14.1.0/dist/markdown-it.min.js');
      }

      const md = window.markdownit({
        html: true,
        linkify: true,
        typographer: true,
        breaks: true
      });

      const html = md.render(mdText);

      const theme = settings.theme === 'auto'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : settings.theme;

      const container = document.createElement('div');
      container.id = 'ainote-rendered';
      container.className = `ainote-theme-${theme}`;
      container.style.cssText = `
        position: relative;
        max-width: 900px;
        margin: 0 auto;
        padding: 32px;
        font-size: ${settings.fontSize}px;
        line-height: 1.6;
      `;
      container.innerHTML = html;

      document.body.innerHTML = '';
      document.body.appendChild(container);

      // 添加主题切换器（渲染后的右上角）
      createThemeSwitcher(container);

      // ===== 关键变更：使用管道执行所有渲染器 =====
      // 替代原来逐个调用 renderMermaidBlocks / renderPlantUMLBlocks / ...
      const renderCtx = createRenderContext();
      const result = await AINotePipeline.run(container, renderCtx);

      // 补充 SVG 修复
      fixSvgDisplay(container);

      // 图表缩放（Mermaid/PlantUML 等点击放大）
      initDiagramZoom(container);

      isRendered = true;
      updateToolbarState();

      // MD 文件渲染后自动显示目录
      if (!tocIsOpen) {
        toggleTOC();
      } else {
        // 目录已打开，刷新内容
        var tocContent = document.getElementById('ainote-toc-content');
        if (tocContent) tocContent.innerHTML = generateTOC();
      }

      // 日志：打印渲染结果（可选，帮助调试）
      if (result.failed.length > 0) {
        console.warn('[AINote] 部分渲染器失败:', result.failed.join(', '));
      }
      console.log('[AINote] 渲染完成，成功:', result.success.join(', '));

    } catch (err) {
      console.error('AINote 渲染失败:', err);
      document.body.innerHTML = originalContent || '';
      alert('AINote 渲染失败: ' + err.message);
    }
  }

  // ========== 浮动主题切换器 ==========
  const THEME_OPTIONS = [
    { id: 'orange', label: '橙黄醒目', icon: '🔥', dotClass: 'orange' },
    { id: 'github', label: 'GitHub', icon: '🐙', dotClass: 'github' },
    { id: 'vuepress', label: 'VuePress', icon: '💚', dotClass: 'vuepress' },
    { id: 'gitbook', label: 'GitBook', icon: '📘', dotClass: 'gitbook' },
    { id: 'antd', label: 'Ant Design', icon: '🐜', dotClass: 'antd' },
    { id: 'tailwind', label: 'Tailwind CSS', icon: '🌊', dotClass: 'tailwind' },
    { id: 'material', label: 'Material', icon: '🎨', dotClass: 'material' },
    { id: 'dracula', label: 'Dracula', icon: '🧛', dotClass: 'dracula' },
    { id: 'nord', label: 'Nord', icon: '❄️', dotClass: 'nord' },
    { id: 'gruvbox', label: 'Gruvbox', icon: '📜', dotClass: 'gruvbox' },
    { id: 'catppuccin', label: 'Catppuccin', icon: '🐱', dotClass: 'catppuccin' },
    { id: 'tokyonight', label: 'Tokyo Night', icon: '🌃', dotClass: 'tokyonight' },
  ];

  var _themeSwitcherDocHandler = null;

  function createThemeSwitcher(container) {
    // 避免重复创建
    var existing = document.getElementById('ainote-theme-switcher');
    if (existing) existing.remove();

    // 清除旧的文档点击处理器，防止内存泄漏
    if (_themeSwitcherDocHandler) {
      document.removeEventListener('click', _themeSwitcherDocHandler);
      _themeSwitcherDocHandler = null;
    }

    var currentTheme = settings.theme || 'orange';
    var info = THEME_OPTIONS.find(function(t) { return t.id === currentTheme; }) || THEME_OPTIONS[0];

    var wrapper = document.createElement('div');
    wrapper.id = 'ainote-theme-switcher';
    wrapper.innerHTML = '' +
      '<button class="ainote-theme-btn" title="切换 Markdown 样式主题">' +
        '<span class="theme-current-icon">' + info.icon + '</span>' +
        '<span class="theme-current-label">' + info.label + '</span>' +
      '</button>' +
      '<div class="ainote-theme-dropdown">' +
        THEME_OPTIONS.map(function(t) {
          return '<button class="ainote-theme-option' + (t.id === currentTheme ? ' active' : '') + '" data-theme="' + t.id + '">' +
            '<span class="theme-dot ' + t.dotClass + '"></span>' +
            t.icon + ' ' + t.label +
          '</button>';
        }).join('') +
      '</div>';

    // 按钮点击切换下拉菜单
    var btn = wrapper.querySelector('.ainote-theme-btn');
    var dropdown = wrapper.querySelector('.ainote-theme-dropdown');
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      dropdown.classList.toggle('open');
    });

    // 选项点击
    var options = wrapper.querySelectorAll('.ainote-theme-option');
    for (var i = 0; i < options.length; i++) {
      options[i].addEventListener('click', function() {
        var theme = this.getAttribute('data-theme');
        settings.theme = theme;
        // 保存到 storage
        if (typeof chrome !== 'undefined' && chrome.storage) {
          chrome.storage.sync.set({ theme: theme });
        }
        applySettings();
        dropdown.classList.remove('open');
        // 更新切换器按钮
        updateThemeSwitcherLabel(theme);
      });
    }

    // 点击外部关闭（使用具名函数引用，可正确移除）
    _themeSwitcherDocHandler = function() {
      dropdown.classList.remove('open');
    };
    document.addEventListener('click', _themeSwitcherDocHandler);

    container.appendChild(wrapper);
  }

  function updateThemeSwitcherLabel(theme) {
    var info = THEME_OPTIONS.find(function(t) { return t.id === theme; }) || THEME_OPTIONS[0];
    var iconEl = document.querySelector('#ainote-theme-switcher .theme-current-icon');
    var labelEl = document.querySelector('#ainote-theme-switcher .theme-current-label');
    if (iconEl) iconEl.textContent = info.icon;
    if (labelEl) labelEl.textContent = info.label;
    var opts = document.querySelectorAll('#ainote-theme-switcher .ainote-theme-option');
    for (var i = 0; i < opts.length; i++) {
      opts[i].classList.toggle('active', opts[i].getAttribute('data-theme') === theme);
    }
  }

  // ========== 图表缩放/拖拽弹窗 ==========
  var zoomOverlay = null;
  var zoomStage = null;
  var zoomSvg = null;
  var zoomScale = 1;
  var zoomTx = 0;
  var zoomTy = 0;
  var zoomDragging = false;
  var zoomStartX = 0;
  var zoomStartY = 0;
  var zoomStartTx = 0;
  var zoomStartTy = 0;
  var ZOOM_MIN = 0.3;
  var ZOOM_MAX = 5;
  var ZOOM_STEP = 0.15;

  function createZoomOverlay() {
    if (zoomOverlay) return;

    zoomOverlay = document.createElement('div');
    zoomOverlay.className = 'ainote-zoom-overlay';
    zoomOverlay.innerHTML = '' +
      '<button class="ainote-zoom-close" title="\u5173\u95ed (Esc)">&times;</button>' +
      '<div class="ainote-zoom-toolbar">' +
        '<button class="ainote-zoom-btn" data-action="in" title="\u653E\u5927">\uff0b</button>' +
        '<span class="ainote-zoom-level">100%</span>' +
        '<button class="ainote-zoom-btn" data-action="out" title="\u7F29\u5C0F">\uff0d</button>' +
        '<button class="ainote-zoom-btn" data-action="reset" title="\u91CD\u7F6E">\u21BA</button>' +
        '<button class="ainote-zoom-btn" data-action="fit" title="\u9002\u5408\u7A97\u53E3">\u22A1</button>' +
      '</div>' +
      '<div class="ainote-zoom-stage"></div>';

    zoomStage = zoomOverlay.querySelector('.ainote-zoom-stage');
    var levelEl = zoomOverlay.querySelector('.ainote-zoom-level');

    function closeZoom() {
      if (!zoomOverlay) return;
      document.removeEventListener('keydown', onZoomKey);
      zoomOverlay.remove();
      zoomOverlay = null; zoomStage = null; zoomSvg = null;
      zoomScale = 1; zoomTx = 0; zoomTy = 0; zoomDragging = false;
    }

    zoomOverlay.querySelector('.ainote-zoom-close').addEventListener('click', closeZoom);
    zoomOverlay.addEventListener('click', function(e) {
      if (e.target === zoomOverlay) closeZoom();
    });

    // 工具栏
    var btns = zoomOverlay.querySelectorAll('.ainote-zoom-btn');
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener('click', function(e) {
        e.stopPropagation();
        switch (this.dataset.action) {
          case 'in': applyZoom(zoomScale + ZOOM_STEP); break;
          case 'out': applyZoom(zoomScale - ZOOM_STEP); break;
          case 'reset': resetZoom(); break;
          case 'fit': fitZoom(); break;
        }
      });
    }

    // 滚轮缩放
    zoomStage.addEventListener('wheel', function(e) {
      e.preventDefault();
      var delta = e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
      applyZoom(zoomScale + delta);
    }, { passive: false });

    // 拖拽
    zoomStage.addEventListener('mousedown', function(e) {
      if (e.button !== 0) return;
      zoomDragging = true;
      zoomStartX = e.clientX;
      zoomStartY = e.clientY;
      zoomStartTx = zoomTx;
      zoomStartTy = zoomTy;
      zoomStage.classList.add('dragging');
      e.preventDefault();
    });

    window.addEventListener('mousemove', function(e) {
      if (!zoomDragging) return;
      zoomTx = zoomStartTx + (e.clientX - zoomStartX);
      zoomTy = zoomStartTy + (e.clientY - zoomStartY);
      updateZoomTransform();
    });

    window.addEventListener('mouseup', function() {
      if (zoomDragging) {
        zoomDragging = false;
        if (zoomStage) zoomStage.classList.remove('dragging');
      }
    });

    function onZoomKey(e) {
      if (e.key === 'Escape') { closeZoom(); return; }
      if (e.key === '+' || e.key === '=') { applyZoom(zoomScale + ZOOM_STEP); return; }
      if (e.key === '-') { applyZoom(zoomScale - ZOOM_STEP); return; }
      if (e.key === '0') { resetZoom(); return; }
    }
    document.addEventListener('keydown', onZoomKey);

    function applyZoom(s) {
      zoomScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s));
      if (levelEl) levelEl.textContent = Math.round(zoomScale * 100) + '%';
      updateZoomTransform();
    }

    function updateZoomTransform() {
      if (!zoomSvg) return;
      zoomSvg.style.transform = 'translate(' + zoomTx + 'px, ' + zoomTy + 'px) scale(' + zoomScale + ')';
    }

    function resetZoom() {
      zoomScale = 1; zoomTx = 0; zoomTy = 0;
      if (levelEl) levelEl.textContent = '100%';
      updateZoomTransform();
    }

    function fitZoom() {
      if (!zoomSvg || !zoomStage) return;
      var sw = zoomStage.clientWidth;
      var sh = zoomStage.clientHeight;
      var vw = zoomSvg.getAttribute('width');
      var vh = zoomSvg.getAttribute('height');
      if (vw && vh) { vw = parseFloat(vw); vh = parseFloat(vh); }
      else {
        var bb = zoomSvg.getBBox ? zoomSvg.getBBox() : null;
        if (bb) { vw = bb.width; vh = bb.height; }
        else { vw = 800; vh = 600; }
      }
      var p = 60;
      var sx = (sw - p * 2) / vw;
      var sy = (sh - p * 2) / vh;
      zoomScale = Math.min(sx, sy, 2);
      zoomTx = 0; zoomTy = 0;
      if (levelEl) levelEl.textContent = Math.round(zoomScale * 100) + '%';
      updateZoomTransform();
    }

    document.body.appendChild(zoomOverlay);
  }

  function showZoomDiagram(svgContent) {
    createZoomOverlay();
    if (!zoomStage) return;
    zoomStage.innerHTML = svgContent;
    zoomSvg = zoomStage.querySelector('svg');
    if (zoomSvg) {
      zoomSvg.style.transformOrigin = 'center center';
      zoomSvg.style.transition = 'transform 0.1s ease-out';
      setTimeout(function() { fitZoom(); }, 100);
    } else {
      // 可能是 img 标签（PlantUML 渲染为图片）
      var img = zoomStage.querySelector('img');
      if (img) {
        zoomSvg = img;
        zoomSvg.style.transformOrigin = 'center center';
        zoomSvg.style.transition = 'transform 0.1s ease-out';
        setTimeout(function() { fitZoom(); }, 100);
      }
    }
  }

  function initDiagramZoom(container) {
    var selectors = '.mermaid-chart, .mermaid-svg, .plantuml-chart, .graphviz-chart, .d2-chart';
    var diagrams = container.querySelectorAll(selectors);
    for (var i = 0; i < diagrams.length; i++) {
      var d = diagrams[i];
      if (d.dataset.zoomBound === '1') continue;
      d.dataset.zoomBound = '1';
      d.style.cursor = 'zoom-in';
      d.title = '\u70B9\u51FB\u653E\u5927\u67E5\u770B';
      d.addEventListener('click', function(e) {
        e.stopPropagation();
        var svg = this.querySelector('svg');
        var img = this.querySelector('img');
        if (svg) {
          showZoomDiagram(svg.outerHTML);
        } else if (img) {
          showZoomDiagram('<img src="' + img.src + '" style="max-width:100%;height:auto;" />');
        }
      });
    }
  }

  // ========== 应用设置 ==========
  function applySettings() {
    const container = document.getElementById('ainote-rendered');
    if (!container) return;

    const theme = settings.theme === 'auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : settings.theme;

    container.className = `ainote-theme-${theme}`;
    container.style.fontSize = settings.fontSize + 'px';

    // 同步主题切换器
    updateThemeSwitcherLabel(theme);

    // 重新渲染代码高亮（主题切换时）-- 通过管道重新运行 hljs 渲染器
    if (isRendered) {
      // 清除旧的 hljs 类，以便重新高亮（新主题色）
      var oldBlocks = container.querySelectorAll('pre code.hljs');
      for (var i = 0; i < oldBlocks.length; i++) {
        oldBlocks[i].classList.remove('hljs');
      }

      const renderCtx = createRenderContext();
      var hljsRenderer = null;
      var allRenderers = AINoteRenderers.getAll();
      for (var r = 0; r < allRenderers.length; r++) {
        if (allRenderers[r].id === 'hljs') {
          hljsRenderer = allRenderers[r];
          break;
        }
      }
      if (hljsRenderer && hljsRenderer.detect(container)) {
        hljsRenderer.render(container, renderCtx).catch(function(e) {
          console.warn('[AINote] 主题切换时高亮失败:', e);
        });
      }
    }
  }

  // ========== 恢复原始页面 ==========
  function resetPage() {
    // 移除目录面板
    if (tocPanelEl) {
      tocPanelEl.remove();
      tocPanelEl = null;
      tocIsOpen = false;
    }
    // 清除主题切换器的文档级点击监听
    if (_themeSwitcherDocHandler) {
      document.removeEventListener('click', _themeSwitcherDocHandler);
      _themeSwitcherDocHandler = null;
    }
    if (originalContent) {
      if (bodyStyleCaptured) {
        restoreStandalonePage();
      } else {
        document.body.innerHTML = originalContent;
      }
      isRendered = false;
      currentMarkdownText = '';
      // 恢复后重新挂载独立格式工具栏，便于再次渲染
      rebuildStandaloneToolbar();
      updateToolbarState();
    }
  }

  // ========== 渲染 drawio 文件 ==========
  async function renderDrawio() {
    if (isRendered) return;

    let xml = '';
    const preEl = document.querySelector('pre');
    if (preEl) {
      xml = preEl.textContent || '';
    } else {
      xml = document.body.innerText || '';
    }

    if (!xml || !xml.includes('<mxfile')) return;

    originalContent = document.body.innerHTML;

    document.body.innerHTML = `
      <div id="ainote-drawio-loading" style="
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100vh;
        font-family: sans-serif;
        color: #666;
      ">📐 AINote 正在加载图表...</div>
    `;

    try {
      const iframe = document.createElement('iframe');
      iframe.src = 'https://embed.diagrams.net/?embed=1&ui=kennedy&spin=1&proto=json';
      iframe.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;border:none;z-index:999998;';
      iframe.setAttribute('allowfullscreen', '');

      const onMessage = (event) => {
        if (event.origin !== 'https://embed.diagrams.net') return;
        if (event.data === 'ready' || (typeof event.data === 'string' && event.data.includes('ready'))) {
          iframe.contentWindow.postMessage(JSON.stringify({
            action: 'load',
            autosave: 0,
            xml: xml
          }), 'https://embed.diagrams.net');
        }
      };
      window.addEventListener('message', onMessage);

      const fallbackTimer = setTimeout(() => {
        iframe.contentWindow.postMessage(JSON.stringify({
          action: 'load',
          autosave: 0,
          xml: xml
        }), 'https://embed.diagrams.net');
      }, 3000);

      iframe._ainoteCleanup = () => {
        clearTimeout(fallbackTimer);
        window.removeEventListener('message', onMessage);
      };

      document.body.innerHTML = '';
      document.body.style.margin = '0';
      document.body.style.padding = '0';
      document.body.style.overflow = 'hidden';
      document.body.appendChild(iframe);

      setTimeout(() => {
        isRendered = true;
        addDrawioToolbar();
      }, 4000);
    } catch (err) {
      console.warn('AINote drawio 渲染失败:', err);
      document.body.innerHTML = originalContent;
    }
  }

  // ========== drawio 工具栏 ==========
  function addDrawioToolbar() {
    if (document.getElementById('ainote-toolbar')) return;

    const bar = document.createElement('div');
    bar.id = 'ainote-toolbar';
    bar.style.cssText = 'position:fixed;bottom:20px;right:20px;display:flex;gap:8px;z-index:999999;';

    const btnReset = mkBtn('ainote-btn-reset', '🔙 查看原始 XML', '#ea4335', () => resetPage());
    bar.appendChild(btnReset);
    document.body.appendChild(bar);
  }

  // ========== 导出 PDF ==========
  function exportToPDF() {
    if (!isRendered) {
      alert('请先渲染 Markdown 内容');
      return;
    }

    const style = document.createElement('style');
    style.id = 'ainote-print-style';
    style.textContent = `
      @media print {
        #ainote-toolbar { display: none !important; }
        #ainote-rendered {
          max-width: 100% !important;
          margin: 0 !important;
          padding: 20px !important;
        }
      }
    `;
    document.head.appendChild(style);

    window.print();

    setTimeout(() => {
      const printStyle = document.getElementById('ainote-print-style');
      if (printStyle) printStyle.remove();
    }, 1000);
  }

  // ========== 编辑器模式 ==========
  function toggleEditorMode() {
    if (!isRendered) {
      alert('请先渲染 Markdown 内容');
      return;
    }

    settings.editorMode = !settings.editorMode;

    if (settings.editorMode) {
      enterEditorMode();
    } else {
      exitEditorMode();
    }

    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.sync.set({ editorMode: settings.editorMode });
    }
  }

  function enterEditorMode() {
    const container = document.getElementById('ainote-rendered');
    if (!container) return;

    const wrapper = document.createElement('div');
    wrapper.id = 'ainote-editor-wrapper';
    wrapper.style.cssText = `
      display: flex;
      gap: 20px;
      max-width: 1400px;
      margin: 0 auto;
      padding: 20px;
    `;

    const editorPanel = document.createElement('div');
    editorPanel.id = 'ainote-editor-panel';
    editorPanel.style.cssText = 'flex:1;min-width:0;';

    const textarea = document.createElement('textarea');
    textarea.id = 'ainote-editor-textarea';
    textarea.value = currentMarkdownText;
    textarea.style.cssText = `
      width: 100%;
      height: 80vh;
      padding: 16px;
      border: 1px solid #ddd;
      border-radius: 6px;
      font-family: 'SFMono-Regular', Consolas, monospace;
      font-size: 14px;
      line-height: 1.5;
      resize: vertical;
    `;
    if (settings.theme === 'dark') {
      textarea.style.background = '#161b22';
      textarea.style.color = '#c9d1d9';
      textarea.style.borderColor = '#30363d';
    }

    let previewTimer = null;
    textarea.addEventListener('input', () => {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => {
        currentMarkdownText = textarea.value;
        updatePreview(textarea.value);
      }, 500);
    });

    editorPanel.appendChild(textarea);

    const previewPanel = document.createElement('div');
    previewPanel.id = 'ainote-preview-panel';
    previewPanel.style.cssText = `
      flex: 1;
      min-width: 0;
      overflow-y: auto;
      max-height: 80vh;
    `;

    wrapper.appendChild(editorPanel);
    wrapper.appendChild(previewPanel);

    container.parentNode.replaceChild(wrapper, container);

    updatePreview(currentMarkdownText);
  }

  function exitEditorMode() {
    const wrapper = document.getElementById('ainote-editor-wrapper');
    if (!wrapper) return;
    renderMarkdown();
  }

  // ===== 编辑器预览（使用管道）=====
  async function updatePreview(mdText) {
    if (typeof markdownit === 'undefined') return;

    const previewPanel = document.getElementById('ainote-preview-panel');
    if (!previewPanel) return;

    const md = window.markdownit({
      html: true,
      linkify: true,
      typographer: true,
      breaks: true
    });

    const html = md.render(mdText);
    previewPanel.innerHTML = html;

    // ===== 关键变更：使用管道执行所有渲染器 =====
    const renderCtx = createRenderContext();
    await AINotePipeline.run(previewPanel, renderCtx);
  }

  // ========== 底部工具栏 ==========
  function addToolbar() {
    if (document.getElementById('ainote-toolbar')) return;

    const bar = document.createElement('div');
    bar.id = 'ainote-toolbar';
    bar.style.cssText = 'position:fixed;bottom:20px;right:20px;display:flex;gap:8px;z-index:999999;';

    const btnRender = mkBtn('ainote-btn-render', '📝 渲染', '#1a73e8', () => renderMarkdown());
    const btnEditor = mkBtn('ainote-btn-editor', '✏️ 编辑器', '#34a853', () => toggleEditorMode());
    const btnPDF    = mkBtn('ainote-btn-pdf', '📄 导出PDF', '#f9ab00', () => exportToPDF());
    const btnReset  = mkBtn('ainote-btn-reset', '🔙 恢复', '#ea4335', () => resetPage());

    bar.appendChild(btnRender);
    bar.appendChild(btnEditor);
    bar.appendChild(btnPDF);
    document.body.appendChild(bar);

    setButtonVisible('ainote-btn-editor', false);
    setButtonVisible('ainote-btn-pdf', false);
    setButtonVisible('ainote-btn-reset', false);
  }

  // ========== 目录 ==========
  var tocPanelEl = null;
  var tocIsOpen = false;

  function generateTOC() {
    var container = document.getElementById('ainote-rendered');
    if (!container) return '';

    var headings = container.querySelectorAll('h1, h2, h3');
    if (!headings.length) return '';

    var html = '';
    var stack = [];
    for (var i = 0; i < headings.length; i++) {
      var h = headings[i];
      var level = parseInt(h.tagName.charAt(1));
      var id = 'ainote-heading-' + i;
      h.id = id;

      while (stack.length > 0 && stack[stack.length - 1] >= level) {
        stack.pop();
        html += '</li></ul>';
      }
      if (stack.length === 0 || stack[stack.length - 1] < level) {
        html += '<ul class="ainote-toc-tree">';
        stack.push(level);
      }
      html += '<li class="ainote-toc-item ainote-toc-level-' + level + '">' +
        '<a href="#' + id + '" onclick="document.getElementById(\'' + id + '\').scrollIntoView({behavior:\'smooth\'});return false">' +
        escapeHtml(h.textContent) + '</a>';
    }
    while (stack.length > 0) { stack.pop(); html += '</li></ul>'; }
    return html;
  }

  function toggleTOC() {
    if (!tocPanelEl) {
      tocPanelEl = document.createElement('div');
      tocPanelEl.id = 'ainote-toc-panel';
      tocPanelEl.style.cssText =
        'position:fixed;top:0;left:0;width:260px;height:100vh;' +
        'overflow-y:auto;z-index:999990;padding:16px 12px;' +
        'background:' + (settings.theme === 'dark' ? '#161b22' : '#f6f8fa') + ';' +
        'color:' + (settings.theme === 'dark' ? '#c9d1d9' : '#24292f') + ';' +
        'border-right:1px solid ' + (settings.theme === 'dark' ? '#30363d' : '#d0d7de') + ';' +
        'font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:13px;' +
        'box-shadow:2px 0 12px rgba(0,0,0,0.1);display:none;';
      tocPanelEl.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
        '<span style="font-size:14px;font-weight:600;">📑 目录</span>' +
        '<span id="ainote-toc-close" style="cursor:pointer;font-size:16px;color:#888;line-height:1;" title="关闭目录">&times;</span>' +
        '</div>' +
        '<div id="ainote-toc-content">' + generateTOC() + '</div>';
      document.body.appendChild(tocPanelEl);

      document.getElementById('ainote-toc-close').addEventListener('click', toggleTOC);

      // 调整页面内容左侧留出空间
      var rendered = document.getElementById('ainote-rendered');
      if (rendered) rendered.style.marginLeft = '260px';
    }

    tocIsOpen = !tocIsOpen;
    tocPanelEl.style.display = tocIsOpen ? 'block' : 'none';

    var rendered = document.getElementById('ainote-rendered');
    if (rendered) rendered.style.marginLeft = tocIsOpen ? '260px' : '0';

    // 更新 TOC 内容
    if (tocIsOpen) {
      var tocContent = document.getElementById('ainote-toc-content');
      if (tocContent) tocContent.innerHTML = generateTOC();
    }
  }

  function setButtonVisible(id, visible) {
    const btn = document.getElementById(id);
    if (btn) btn.style.display = visible ? '' : 'none';
  }

  function updateToolbarState() {
    setButtonVisible('ainote-btn-editor', isRendered);
    setButtonVisible('ainote-btn-pdf', isRendered);
    setButtonVisible('ainote-btn-reset', isRendered);
    setButtonVisible('ainote-btn-render', !isRendered);
  }

  // ========== 键盘快捷键 ==========
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'R') {
      e.preventDefault();
      if (isRendered) {
        resetPage();
      } else if (detectStandaloneFormat()) {
        renderStandaloneFormat();
      } else {
        renderMarkdown();
      }
    }

    if (e.ctrlKey && e.shiftKey && e.key === 'E') {
      e.preventDefault();
      toggleEditorMode();
    }

    if (e.ctrlKey && e.shiftKey && e.key === 'D') {
      e.preventDefault();
      exportToPDF();
    }
  });

  // ========== 页面加载检测 ==========
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (isMdFile()) addToolbar();
      else if (isDrawioFile()) renderDrawio();
      else if (detectStandaloneFormat()) initStandaloneRenderer();
      else if (isBlobMdPage()) addBlobToolbar();
      // 从 blob 页面跳转过来的自动渲染
      if (window.location.hash === '#ainote-render') {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        if (isMdFile()) renderMarkdown();
      }
    });
  } else {
    if (isMdFile()) addToolbar();
    else if (isDrawioFile()) renderDrawio();
    else if (detectStandaloneFormat()) initStandaloneRenderer();
    else if (isBlobMdPage()) addBlobToolbar();
    // 从 blob 页面跳转过来的自动渲染
    if (window.location.hash === '#ainote-render') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
      if (isMdFile()) renderMarkdown();
    }
  }
})();
