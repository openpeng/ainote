/**
 * renderer-registry.js - 渲染器注册表
 * 支持代码块渲染器和独立文件格式渲染器
 */

class RendererRegistry {
  constructor() {
    this._renderers = [];
    this._standaloneRenderers = [];
  }

  /**
   * 注册代码块渲染器
   * @param {Object} meta - { id, name, codeBlockLanguages, detect, render }
   */
  register(meta) {
    if (!meta.id || !meta.name || !meta.detect || !meta.render) {
      console.warn('[AINote] 渲染器注册失败：缺少必要字段', meta);
      return;
    }
    this._renderers.push(meta);
  }

  /**
   * 注册独立文件格式渲染器
   * @param {Object} meta - { id, name, filePattern, renderStandalone }
   */
  registerStandalone(meta) {
    if (!meta.id || !meta.name || !meta.filePattern || !meta.renderStandalone) {
      console.warn('[AINote] 独立渲染器注册失败：缺少必要字段', meta);
      return;
    }
    this._standaloneRenderers.push(meta);
  }

  /**
   * 获取所有可应用于容器的渲染器
   */
  getApplicable(container) {
    return this._renderers.filter(r => {
      try { return r.detect(container); } catch (_e) { return false; }
    });
  }

  /**
   * 根据文件路径匹配独立渲染器
   */
  getForFile(pathname) {
    for (const r of this._standaloneRenderers) {
      try {
        const re = new RegExp(r.filePattern, 'i');
        if (re.test(pathname)) return r;
      } catch (_e) {
        // 匹配失败时跳过该渲染器
      }
    }
    return null;
  }

  getAll() {
    return [...this._renderers];
  }

  getStandaloneAll() {
    return [...this._standaloneRenderers];
  }

  /**
   * 通过 ID 获取渲染器
   */
  getById(id) {
    return this._renderers.find(r => r.id === id) || this._standaloneRenderers.find(r => r.id === id) || null;
  }

  /**
   * 检查渲染器是否已注册
   */
  has(id) {
    return this.getById(id) !== null;
  }

  /**
   * 通过 ID 注销代码块渲染器
   */
  unregister(id) {
    const idx = this._renderers.findIndex(r => r.id === id);
    if (idx !== -1) {
      this._renderers.splice(idx, 1);
      return true;
    }
    return false;
  }

  /**
   * 通过 ID 注销独立渲染器
   */
  unregisterStandalone(id) {
    const idx = this._standaloneRenderers.findIndex(r => r.id === id);
    if (idx !== -1) {
      this._standaloneRenderers.splice(idx, 1);
      return true;
    }
    return false;
  }

  /**
   * 清空所有渲染器（用于测试/重置）
   */
  clear() {
    this._renderers = [];
    this._standaloneRenderers = [];
  }
}

const registry = new RendererRegistry();
export default registry;
