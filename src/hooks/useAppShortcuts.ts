/**
 * 全局快捷键（Ctrl+S/O/N/Z/Y/F/H/G/W、Ctrl+Tab 切换标签）。
 * effect 刻意不带依赖数组：每次渲染重新注册，保证闭包里始终是最新回调；
 * 编辑器 keymap 已接管的按键（已 preventDefault，但事件仍会冒泡到 window）不再重复处理。
 */
import { useEffect } from 'react';
import type { RefObject } from 'react';

export interface ShortcutHandlers {
  save: () => void;
  saveAs: () => void;
  openFile: () => void;
  newFile: () => void;
  undo: () => void;
  redo: () => void;
  openFind: (showReplace?: boolean, goto?: boolean) => void;
  closeActiveTab: () => void;
  switchTab: (delta: 1 | -1) => void;
  hasTab: () => boolean;
  /** 打印当前标签页（Ctrl+P；安卓无打印对话框，调用方不注册） */
  print?: () => void;
}

/** 无原生文本栈的 input 类型（不该吃掉文档撤销/重做） */
const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color', 'hidden',
]);

/**
 * 焦点是否在原生文本控件上（文本 input / textarea）。
 * 这些控件里的编辑是未提交的本地草稿（CSV 单元格、预览表格单元格、公式栏、查找框），
 * 撤销/重做应交给控件原生栈：若抢走做文档级快照撤销，回退的是上一次提交——
 * 会出现「B 格草稿不动、A 格整块被撤销」的错位（v1.6.3 用户实测回归）。
 * CodeMirror 是 contenteditable 不在此列（自带 keymap 且已 preventDefault）；复选框也没有文本栈。
 */
function isTextEditingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement) return true;
  if (t instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(t.type);
  return false;
}

export function useAppShortcuts(handlers: ShortcutHandlers) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && e.shiftKey) {
        e.preventDefault();
        handlers.saveAs();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.shiftKey) {
        e.preventDefault();
        handlers.save();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'o') {
        e.preventDefault();
        handlers.openFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault();
        handlers.newFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (isTextEditingTarget(e.target)) return; // 草稿交给原生撤销，不拦截
        e.preventDefault();
        handlers.undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        if (isTextEditingTarget(e.target)) return;
        e.preventDefault();
        handlers.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !e.shiftKey) {
        if (handlers.hasTab()) { e.preventDefault(); handlers.openFind(false, false); }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        if (handlers.hasTab()) { e.preventDefault(); handlers.openFind(true, false); }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        if (handlers.hasTab()) { e.preventDefault(); handlers.openFind(false, true); }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        /* 浏览器里 Ctrl+W 归浏览器管无法拦截；打包后的应用内生效 */
        e.preventDefault();
        handlers.closeActiveTab();
      } else if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        handlers.switchTab(e.shiftKey ? -1 : 1);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && handlers.print) {
        e.preventDefault();
        handlers.print();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });
}
