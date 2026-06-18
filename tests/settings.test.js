/**
 * settings.test.js — Settings 模块单元测试
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import settings, { DEFAULTS } from '../src/js/settings.js';

// localStorage mock 会在 jsdom 环境下自动提供

describe('Settings', () => {
  beforeEach(() => {
    localStorage.clear();
    // 重置 settings 实例状态到默认值
    settings.update(DEFAULTS);
  });

  describe('默认值', () => {
    it('应返回正确的默认值', () => {
      expect(settings.get('theme')).toBe('light');
      expect(settings.get('mdTheme')).toBe('orange');
      expect(settings.get('fontSize')).toBe(16);
      expect(settings.get('autoRender')).toBe(true);
      expect(settings.get('lineNumbers')).toBe(true);
      expect(settings.get('editorMode')).toBe(false);
    });

    it('不存在的 key 应返回 undefined', () => {
      expect(settings.get('nonExistent')).toBeUndefined();
    });

    it('getAll 应返回完整设置对象', () => {
      const all = settings.getAll();
      expect(all).toMatchObject(DEFAULTS);
    });
  });

  describe('set', () => {
    it('应正确设置单个值', () => {
      settings.set('theme', 'dark');
      expect(settings.get('theme')).toBe('dark');
    });

    it('设置值应持久化到 localStorage', () => {
      settings.set('fontSize', 20);
      const stored = JSON.parse(localStorage.getItem('ainote-settings'));
      expect(stored.fontSize).toBe(20);
    });
  });

  describe('update', () => {
    it('应正确批量更新', () => {
      settings.update({ theme: 'dark', fontSize: 18 });
      expect(settings.get('theme')).toBe('dark');
      expect(settings.get('fontSize')).toBe(18);
      // 未更新的应保持原值
      expect(settings.get('mdTheme')).toBe('orange');
    });
  });

  describe('reset', () => {
    it('应恢复所有设置为默认值', () => {
      settings.set('theme', 'dark');
      settings.set('fontSize', 20);
      settings.reset();
      expect(settings.get('theme')).toBe('light');
      expect(settings.get('fontSize')).toBe(16);
    });
  });

  describe('onChange 监听', () => {
    it('set 时应触发监听器', () => {
      const fn = vi.fn();
      settings.onChange(fn);
      settings.set('theme', 'dark');
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'theme', value: 'dark' }),
        expect.any(Object),
      );
    });

    it('update 时应触发监听器', () => {
      const fn = vi.fn();
      settings.onChange(fn);
      settings.update({ theme: 'dark' });
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn.mock.calls[0][0]).toHaveProperty('theme', 'dark');
    });

    it('单个监听器异常不应影响其他监听器', () => {
      const badFn = vi.fn(() => { throw new Error('boom'); });
      const goodFn = vi.fn();
      settings.onChange(badFn);
      settings.onChange(goodFn);
      // 不应抛出异常
      expect(() => settings.set('fontSize', 20)).not.toThrow();
      expect(goodFn).toHaveBeenCalledTimes(1);
    });
  });
});
