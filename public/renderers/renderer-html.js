// ========== HTML 文件渲染器 ==========
// 场景：浏览器把 .html/.htm/.xhtml 当纯文本展示（raw 链接、静态服务器返回
// text/plain 等），屏幕上只剩源码。此渲染器用沙箱 iframe 把源码渲染成真实页面。
//
// 安全约定：只在「纯文本源码页」上接管渲染。正常网页（Content-Type: text/html）
// 一律不触发，避免把线上页面替换掉。
(function() {
  'use strict';

  // 这些标签即使出现在 body 里也不代表页面有真实内容
  var NON_CONTENT_TAGS = {
    SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, TITLE: 1, BASE: 1, NOSCRIPT: 1
  };

  /**
   * 当前页面是否是浏览器展示的「纯文本源码页」
   * @returns {boolean}
   */
  function isRawTextPage() {
    if (typeof document === 'undefined' || !document.body) return false;

    var contentType = (document.contentType || '').toLowerCase();
    if (contentType) return contentType === 'text/plain';

    // contentType 缺失时的回退判断：浏览器用单个 <pre> 包住纯文本文件
    var pre = document.body.querySelector('pre');
    if (!pre) return false;

    var children = document.body.children;
    for (var i = 0; i < children.length; i++) {
      var el = children[i];
      if (el !== pre && !NON_CONTENT_TAGS[el.tagName]) return false;
    }
    return true;
  }

  AINoteRenderers.registerStandalone({
    id: 'htmlview',
    name: 'HTML',
    filePattern: '\\.x?html?$',
    dependencies: [],          // 纯浏览器能力，无第三方库
    autoRender: true,          // 源码页没有阅读价值，直接渲染（工具栏渲染后自动挂载）

    /**
     * 注册表在 path 命中 filePattern 后调用，用于排除正常网页
     * @returns {boolean} 只有源码页才允许接管
     */
    canHandle: function() {
      return isRawTextPage();
    },

    renderStandalone: async function(rawContent, ctx) {
      var htmlText = rawContent || '';
      if (!htmlText.trim()) throw new Error('HTML 内容为空');

      var isDark = ctx.settings && ctx.settings.theme === 'dark';
      var bg = isDark ? '#0d1117' : '#ffffff';

      // 清空原始源码页，只保留预览 iframe
      document.body.innerHTML = '';
      document.body.style.cssText =
        'margin:0;padding:0;overflow:hidden;background:' + bg + ';';

      var frame = document.createElement('iframe');
      frame.id = 'ainote-html-preview';
      frame.className = 'ainote-r-html-frame';
      frame.style.cssText = 'display:block;width:100%;height:100vh;border:0;background:' + bg + ';';
      // 沙箱预览：只放行脚本（不少 AI 生成的 HTML 靠脚本渲染内容），
      // 不授予同源权限，预览内容拿不到宿主的 Cookie、storage 与 window 引用；
      // 表单、弹窗、下载、对话框默认拦截。
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      // srcdoc 继承父页面 URL 作为基准地址，HTML 里的相对路径（图片/CSS）依然可用
      frame.setAttribute('srcdoc', htmlText);

      document.body.appendChild(frame);
    }
  });

})();
