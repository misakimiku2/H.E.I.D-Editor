// @vitest-environment jsdom
/**
 * 全局撤销/重做快捷键的路由规则：
 * 焦点在原生文本控件（文本 input / textarea）上时，Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
 * 必须交还给控件的原生编辑栈（不拦截、不触发文档级快照撤销）。
 *
 * 背景：CSV 网格与 Markdown 预览表格的单元格编辑都是「受控输入框本地草稿 +
 * blur/Enter 才提交」的模型。草稿未提交期间按 Ctrl+Z，全局处理器此前无条件
 * 拦截并回退了文档快照——结果 B 格草稿原封不动，上一处提交（A 格整格内容）
 * 反而被撤销，正是用户报的「在 B 格撤销，消失的却是 A 格」。
 *
 * 反例（仍走文档撤销）：焦点在普通界面（body）或复选框上——复选框没有
 * 原生文本栈，Markdown 任务勾选的撤销必须继续由文档快照承担。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useAppShortcuts, type ShortcutHandlers } from './useAppShortcuts';

/* React 19 手写 createRoot 测试需显式声明 act 环境 */
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement | null = null;
let handlers: ShortcutHandlers;

function Harness() {
  useAppShortcuts(handlers);
  return null;
}

function render() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => { root!.render(<Harness />); });
}

/** 在真实挂载的元素上派发按键（冒泡到 window 才会被全局监听收到，与真实输入一致） */
function pressKey(target: HTMLElement, init: KeyboardEventInit): KeyboardEvent {
  target.focus();
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  handlers = {
    save: vi.fn(), saveAs: vi.fn(), openFile: vi.fn(), newFile: vi.fn(),
    undo: vi.fn(), redo: vi.fn(),
    openFind: vi.fn(), closeActiveTab: vi.fn(), switchTab: vi.fn(), hasTab: () => true,
  };
  render();
});

afterEach(() => {
  act(() => { root?.unmount(); });
  container?.remove();
  root = null;
  container = null;
});

describe('useAppShortcuts 撤销路由', () => {
  it('焦点在普通界面（body）上：Ctrl+Z 走文档撤销', () => {
    const e = pressKey(document.body, { key: 'z', ctrlKey: true });
    expect(handlers.undo).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it('焦点在文本 input（预览表格单元格草稿）上：Ctrl+Z 不拦截、不触发文档撤销', () => {
    const input = document.createElement('input');
    container!.appendChild(input);
    const e = pressKey(input, { key: 'z', ctrlKey: true });
    expect(handlers.undo).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false); // 不拦截，原生撤销才能生效
  });

  it('焦点在 textarea（CSV 单元格/公式栏草稿）上：Ctrl+Z 不拦截、不触发文档撤销', () => {
    const ta = document.createElement('textarea');
    container!.appendChild(ta);
    const e = pressKey(ta, { key: 'z', ctrlKey: true });
    expect(handlers.undo).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });

  it('焦点在 textarea 上：Ctrl+Shift+Z 与 Ctrl+Y 同样交还原生重做', () => {
    const ta = document.createElement('textarea');
    container!.appendChild(ta);
    pressKey(ta, { key: 'z', ctrlKey: true, shiftKey: true });
    pressKey(ta, { key: 'y', ctrlKey: true });
    expect(handlers.redo).not.toHaveBeenCalled();
  });

  it('焦点在复选框上：Ctrl+Z 仍走文档撤销（复选框没有原生文本栈）', () => {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    container!.appendChild(cb);
    pressKey(cb, { key: 'z', ctrlKey: true });
    expect(handlers.undo).toHaveBeenCalledTimes(1);
  });

  it('文本控件上其他快捷键不受影响：Ctrl+S 仍触发保存', () => {
    const ta = document.createElement('textarea');
    container!.appendChild(ta);
    pressKey(ta, { key: 's', ctrlKey: true });
    expect(handlers.save).toHaveBeenCalledTimes(1);
  });
});
