import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Filter, Plus, StretchHorizontal, WrapText, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useT } from '../lib/i18nContext';
import { clipboardReadPermissionState } from '../lib/fileOps';
import { IS_TOUCH_PRIMARY } from '../lib/platform';
import { ContextMenu, type ContextMenuItem, type ContextMenuState } from './ContextMenu';
import { useLongPress } from '../hooks/useLongPress';
import {
  blockToHtml, clearCells, computeRowOrder, deleteCols, deleteRows, estimateColumnWidths, estimateWrappedLines, fillDir, fillInto,
  insertColAfter, insertColBefore, insertRowAbove, insertRowBelow, moveCol, moveRow,
  parseClipboardTable, parseCsv, parseHtmlTable, selectionToTsv, serializeCsv, setCells, swapCols, swapRows,
  type CsvDelimiter, type CsvSortState, type GridRect,
} from '../lib/csv';

/**
 * CSV 网格编辑器：tab.content 字符串的"工作视图"。
 * 组件不拥有数据——解析出 string[][] 渲染，任何编辑都经纯函数变换后
 * serializeCsv 回传 onChange（对接 updateTabContent，撤销/脏标记/diff 时间线自动生效）。
 * 行虚拟滚动（只渲染可视区±缓冲），列标/行号 CSS sticky；列不虚拟化。
 */

/** 缺省数据行行高；列标行（HEADER_H）固定不随行高缩放 */
const DEFAULT_ROW_H = 28;
const ROW_NUM_W = 48;
const HEADER_H = 28;
/** 行高拖拽的上下限（px） */
const MIN_ROW_H = 16;
const MAX_ROW_H = 400;
/** 「自适应表格大小」的内容宽度封顶（显示宽单位）：默认自适应首开时封顶 40 防
    超宽首屏，按钮是显式请求，给到能包住长文本的量级 */
const FIT_WIDTH_MAX = 200;
/** 换行文本的每行像素高（text-xs 口径），自适应行高与换行单元格行距共用 */
const FIT_LINE_H = 20;
const GHOST_ROWS = 30;
const GHOST_COLS = 8;
const OVERSCAN = 10;
/** 列宽单位（约 1 字符显示宽）对应像素；单位语义见 csv.ts estimateColumnWidths */
const PX_PER_UNIT = 8;
const CELL_PAD_X = 8;
/** 空白列（未手动指定宽度）的缺省显示单位 */
const DEFAULT_COL_UNITS = 6;
/** 底部/右侧「追加行列」控制条尺寸与单次上限；空白行列只扩展编辑画布，不写入内容 */
const ADD_ROW_BAR_H = 32;
/** 右侧追加列条：桌面端收窄成竖向小条，移动端加宽到便于触控 */
const ADD_COL_BAR_W = 48;
const ADD_ROW_BAR_H_TOUCH = 52;
const ADD_COL_BAR_W_TOUCH = 76;
const MAX_ADD_ROWS = 1000;
const MAX_ADD_COLS = 100;
const MIN_COL_UNITS = 3;
/** 手动列宽哨兵：恢复自适应 */
const AUTO_W = -1;
/** 拖拽落点热区：距列间/行间网格线 N px 内 = 插入式移动，否则 = 与该列/行互换。
    行高仅 28px，行向热区取小值给互换留出中部空间 */
const COL_LINE_EDGE = 8;
const ROW_LINE_EDGE = 5;
/** 触屏选区延展把手：命中区 36px（视觉 12px 圆点）。不取满 48 是因为把手锚在
    活动格右下角，命中区再大会吞掉相邻格角部的点击 */
const SEL_HANDLE_HIT = 36;

export interface CsvGridEditorProps {
  content: string;
  delimiter: CsvDelimiter;
  isDarkMode: boolean;
  headerOn: boolean;
  readOnly?: boolean;
  /** 手动列宽（显示宽单位，tab.csvColWidths；AUTO_W=恢复自适应）；未提供的列用自适应值 */
  manualWidths?: number[];
  /** 手动行高（按显示行下标，px；tab.csvRowHeights；缺省/0=用默认 rowH） */
  manualRowHeights?: number[];
  /** 数据行行高（px）；缺省 28（tab.csvRowH） */
  rowH?: number;
  /** 单元格内容自动换行（tab.csvWrap）；换行时行内多行按 FIT_LINE_H 排布 */
  wrap?: boolean;
  /** 编辑画布最少行数（tab.csvCanvasRows；只扩展视图，不写入内容） */
  canvasRows?: number;
  /** 编辑画布最少列数（tab.csvCanvasCols；只扩展视图，不写入内容） */
  canvasCols?: number;
  onChange: (content: string) => void;
  onHeaderToggle: (on: boolean) => void;
  onWidthsChange: (w: number[]) => void;
  onRowHChange?: (h: number) => void;
  onRowHeightsChange?: (hs: number[]) => void;
  onWrapChange?: (on: boolean) => void;
  onCanvasRowsChange?: (n: number) => void;
  onCanvasColsChange?: (n: number) => void;
  /** 数据区行列数（供状态栏展示）；第三参为排序/筛选下的可见行数（缺省同 rows） */
  onShape?: (rows: number, cols: number, visibleRows?: number) => void;
}

type CellPos = { r: number; c: number };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** 追加数量输入：空串/非法值按 1，越界钳制；小数向下取整 */
const normalizeAddCount = (text: string, max: number) =>
  clamp(Math.floor(Number(text)) || 1, 1, max);
const sameRect = (a: GridRect, b: GridRect) =>
  a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;
const inRect = (rg: GridRect, r: number, c: number) =>
  r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2;

/** 列号 → 表格软件记法（0→A, 25→Z, 26→AA） */
export function colLabel(c: number): string {
  let n = c + 1;
  let s = '';
  while (n > 0) {
    n--;
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}
export const cellAddr = (p: CellPos) => `${colLabel(p.c)}${p.r + 1}`;

const NUMERIC_CELL_RE = /^[+-]?\d+(?:\.\d+)?$/;

export const CsvGridEditor = React.memo<CsvGridEditorProps>(function CsvGridEditor({
  content, delimiter, isDarkMode, headerOn, readOnly = false,
  manualWidths, manualRowHeights, rowH = 28, wrap = false, canvasRows = 0, canvasCols = 0,
  onChange, onHeaderToggle, onWidthsChange, onRowHChange, onRowHeightsChange, onWrapChange,
  onCanvasRowsChange, onCanvasColsChange, onShape,
}) {
  const t = useT();
  /* 触屏交互层：长按弹右键同款菜单、再点已选格进编辑、选区延展把手；
     桌面（鼠标为主）路径零变化 */
  const TOUCH = IS_TOUCH_PRIMARY;
  const { bind: bindMenu } = useLongPress();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const proxyRef = useRef<HTMLTextAreaElement | null>(null);
  const editInputRef = useRef<HTMLTextAreaElement | null>(null);
  const formulaInputRef = useRef<HTMLTextAreaElement | null>(null);
  /* 填充拖拽中的目标块：ref 供 mouseup 读取，避免在 setState 更新器里做提交副作用 */
  const fillRectRef = useRef<GridRect | null>(null);
  /* 拖拽框选进行中标记（window 级 mousemove 扩展选区） */
  const dragSelectingRef = useRef(false);
  /* 触屏按下的格子信息：选择与「再点已选格进编辑」推迟到 compat mousedown（仅 tap
     会合成）执行——pointerdown 就收拢选区的话，长按菜单弹出前选区已被破坏，
     「框选后长按菜单内做填充」就永远拿不到多格选区 */
  const tapInfoRef = useRef<{ r: number; c: number; wasActive: boolean } | null>(null);

  /* ---- 数据派生 ---- */
  const grid = useMemo(() => parseCsv(content, delimiter), [content, delimiter]);
  const dataRows = grid.length;
  const dataCols = useMemo(() => grid.reduce((m, r) => Math.max(m, r.length), 0), [grid]);

  /* ---- 只读态排序 / 筛选（视图变换，不改写数据） ---- */
  const [sort, setSort] = useState<CsvSortState | null>(null);
  const [filter, setFilter] = useState('');
  const viewOrder = useMemo(
    () => computeRowOrder(grid, { sort, filter, headerOn }),
    [grid, sort, filter, headerOn],
  );
  const viewTransformed = !!sort || filter.trim() !== '';
  /* 显示行 → 原始行（未变换时恒等） */
  const origRow = useCallback((r: number): number =>
    viewTransformed ? (viewOrder[r] ?? r) : r, [viewTransformed, viewOrder]);

  /* ---- 追加编辑画布：只扩展可视网格，不改内容。
     尾部空白行列被 serializeCsv 裁剪，填入数据后才随 setCells 落盘；
     最少尺寸存标签页状态，切文本视图/切换标签页后仍保留 ---- */
  const [viewMinRows, setViewMinRows] = useState(canvasRows);
  const [viewMinCols, setViewMinCols] = useState(canvasCols);
  const [addRowsText, setAddRowsText] = useState('10');
  const [addColsText, setAddColsText] = useState('1');
  /* 追加后滚动跟随：控制条保持在原可视位置，同时让新增空白区进入视口 */
  const followScrollRef = useRef<{ rows: number; cols: number } | null>(null);

  const baseRows = Math.max(dataRows + 1, GHOST_ROWS);
  const baseCols = Math.max(dataCols + 1, GHOST_COLS);
  const totalRows = viewTransformed ? viewOrder.length : Math.max(baseRows, canvasRows, viewMinRows);
  const totalCols = Math.max(baseCols, canvasCols, viewMinCols);

  useEffect(() => {
    onShape?.(dataRows, dataCols, viewTransformed ? viewOrder.length - (headerOn ? 1 : 0) : dataRows);
  }, [dataRows, dataCols, viewTransformed, viewOrder, headerOn, onShape]);

  const autoUnits = useMemo(() => estimateColumnWidths(grid), [grid]);
  const colUnits = useMemo(
    () => Array.from({ length: totalCols }, (_, c) => {
      const manual = manualWidths?.[c];
      return manual && manual > 0 ? manual : autoUnits[c] ?? DEFAULT_COL_UNITS;
    }),
    [autoUnits, manualWidths, totalCols],
  );
  const colLeft = useMemo(() => {
    const acc = [0];
    for (let c = 0; c < totalCols; c++) acc.push(acc[c] + colUnits[c] * PX_PER_UNIT + CELL_PAD_X * 2);
    return acc;
  }, [colUnits]);
  const gridWidth = colLeft[totalCols];

  /* ---- 选区与编辑状态 ---- */
  const [anchor, setAnchor] = useState<CellPos>({ r: 0, c: 0 });
  const [focus, setFocus] = useState<CellPos>({ r: 0, c: 0 });
  /* src 记录编辑从哪发起：cell=单元格内输入框，bar=顶部编辑栏。
     两处入口共用同一份编辑值；焦点接管/blur 提交语义都靠它区分 */
  const [editing, setEditing] = useState<{ r: number; c: number; value: string; src: 'cell' | 'bar' } | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [fillDrag, setFillDrag] = useState<GridRect | null>(null);
  /* 列/行拖拽进行中：kind 维度、mode 落在列/行上（swap 互换）还是网格线上（insert 插入）、
     from 源下标、to 目标（swap=目标下标，insert=插入边界下标） */
  const [swapDrag, setSwapDrag] = useState<{
    kind: 'row' | 'col'; mode: 'swap' | 'insert'; from: number; to: number;
  } | null>(null);
  const [widthDrag, setWidthDrag] = useState<{ c: number; units: number } | null>(null);
  /* 行高拖拽中的本地预览（松手提交 onRowHeightsChange） */
  const [rowHeightDrag, setRowHeightDrag] = useState<{ r: number; h: number } | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(400);

  const rect: GridRect = useMemo(() => ({
    r1: Math.min(anchor.r, focus.r), c1: Math.min(anchor.c, focus.c),
    r2: Math.max(anchor.r, focus.r), c2: Math.max(anchor.c, focus.c),
  }), [anchor, focus]);
  /* ---- Ctrl 多选：rect 是主选区（anchor/focus 派生，承接键盘导航与编辑），
     extraRanges 是 Ctrl 点选/拖出的附加选区；高亮、复制、清除作用于全部选区 ---- */
  const [extraRanges, setExtraRanges] = useState<GridRect[]>([]);
  const allRanges = useMemo(
    () => [rect, ...extraRanges.filter(rg => !sameRect(rg, rect))],
    [rect, extraRanges],
  );
  const allRangesRef = useRef(allRanges);
  allRangesRef.current = allRanges;
  const single = allRanges.length === 1 && rect.r1 === rect.r2 && rect.c1 === rect.c2;
  /* 剪贴板/清除/增删行列等操作经 ref 读选区：右键菜单先收拢选区再弹菜单，
     回调触发时（点击菜单项）读到的已是新选区，而不是菜单创建时的闭包旧值 */
  const rectRef = useRef(rect);
  rectRef.current = rect;
  /* editing 镜像：拖拽收尾的 rAF 与 blur 回调触发时读最新编辑态（闭包里是旧值） */
  const editingRef = useRef(editing);
  editingRef.current = editing;
  /** 网格收回键盘焦点。双击的第二下 mouseup 先于 dblclick 注册 rAF，而浏览器把
      mousedown/mouseup/click/dblclick 同批派发——rAF 会在编辑框拿到焦点之后才跑，
      此刻若编辑已开启必须让位，否则 wrapper.focus() 抢走焦点 → blur → 编辑框闪现即关 */
  const refocusGridSoon = useCallback(() => {
    requestAnimationFrame(() => { if (!editingRef.current) wrapperRef.current?.focus(); });
  }, []);

  /* ---- 行高基础：逐行高度（manualRowHeights，0/缺省=默认 rowH；拖拽中优先取预览值）
     与行顶位置前缀和（虚拟滚动、命中、拖拽指示都以此为基准） ---- */
  const rowHeightOf = useCallback((r: number) => {
    if (rowHeightDrag && rowHeightDrag.r === r) return rowHeightDrag.h;
    const h = manualRowHeights?.[r];
    return h && h > 0 ? h : rowH;
  }, [manualRowHeights, rowH, rowHeightDrag]);
  const rowTops = useMemo(() => {
    const tops: number[] = new Array(totalRows + 1).fill(0);
    for (let r = 0; r < totalRows; r++) tops[r + 1] = tops[r] + rowHeightOf(r);
    return tops;
  }, [totalRows, rowHeightOf]);
  /** y（网格内容坐标）→ 所在行：最大的 r 使 rowTops[r] <= y */
  const rowAtY = useCallback((y: number) => {
    let lo = 0, hi = totalRows - 1, ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rowTops[mid] <= y) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }, [rowTops, totalRows]);

  /* ---- 提交管道：网格变换 → 序列化 → onChange ---- */
  const commitGrid = useCallback((next: string[][]) => {
    onChange(serializeCsv(next, delimiter));
  }, [onChange, delimiter]);

  const setCell = useCallback((r: number, c: number, value: string) => {
    const or = origRow(r); // 排序/筛选态：显示行 → 原始行
    if ((grid[or]?.[c] ?? '') === value) return;
    commitGrid(setCells(grid, { r1: or, c1: c, r2: or, c2: c }, [[value]]));
  }, [grid, commitGrid, origRow]);

  /* ---- 底边/右边控制条：追加空白行、列（纯视图扩展；填入内容后由 setCells 正常落盘） ---- */
  const addCanvasRows = useCallback(() => {
    if (readOnly || viewTransformed) return;
    const n = normalizeAddCount(addRowsText, MAX_ADD_ROWS);
    setAddRowsText(String(n));
    followScrollRef.current = { rows: n, cols: 0 };
    const next = Math.max(viewMinRows, canvasRows, baseRows) + n;
    setViewMinRows(next);
    onCanvasRowsChange?.(next);
  }, [readOnly, viewTransformed, addRowsText, viewMinRows, canvasRows, baseRows, onCanvasRowsChange]);

  const addCanvasCols = useCallback(() => {
    if (readOnly || viewTransformed) return;
    const n = normalizeAddCount(addColsText, MAX_ADD_COLS);
    setAddColsText(String(n));
    followScrollRef.current = { rows: 0, cols: n };
    const next = Math.max(viewMinCols, canvasCols, baseCols) + n;
    setViewMinCols(next);
    onCanvasColsChange?.(next);
  }, [readOnly, viewTransformed, addColsText, viewMinCols, canvasCols, baseCols, onCanvasColsChange]);

  /* 追加后用滚动跟随抵消新增尺寸：原本贴底/贴右的控制条不会跳走，可连续点击 */
  useLayoutEffect(() => {
    const delta = followScrollRef.current;
    if (!delta) return;
    followScrollRef.current = null;
    const vp = viewportRef.current;
    if (!vp) return;
    if (delta.rows > 0) vp.scrollTop += delta.rows * rowH;
    if (delta.cols > 0) vp.scrollLeft += delta.cols * (DEFAULT_COL_UNITS * PX_PER_UNIT + CELL_PAD_X * 2);
  }, [viewMinRows, viewMinCols, rowH]);

  const ensureVisible = useCallback((p: CellPos) => {
    const vp = viewportRef.current;
    if (!vp) return;
    /* 顶部 sticky 覆盖高度：列标 + （可选）表头行 */
    const overlay = HEADER_H + (headerOn ? rowTops[1] : 0);
    const top = HEADER_H + rowTops[p.r];
    const bottom = rowTops[p.r + 1];
    if (top - vp.scrollTop < overlay) vp.scrollTop = Math.max(0, top - overlay);
    else if (bottom - vp.scrollTop > vp.clientHeight) vp.scrollTop = bottom - vp.clientHeight;
    const left = colLeft[p.c];
    const right = colLeft[p.c + 1];
    if (left - vp.scrollLeft < ROW_NUM_W) vp.scrollLeft = Math.max(0, left - ROW_NUM_W);
    else if (right - vp.scrollLeft > vp.clientWidth) vp.scrollLeft = right - vp.clientWidth;
  }, [colLeft, headerOn, rowTops]);

  const moveFocus = useCallback((dr: number, dc: number, extend = false) => {
    const target = {
      r: clamp(focus.r + dr, 0, totalRows - 1),
      c: clamp(focus.c + dc, 0, totalCols - 1),
    };
    setFocus(target);
    if (!extend) setAnchor(target);
    ensureVisible(target);
  }, [focus, totalRows, totalCols, ensureVisible]);

  /* ---- 单元格编辑（单元格内输入框与编辑栏共用同一 editing 状态） ---- */
  const startEdit = useCallback((r: number, c: number, initial?: string) => {
    if (readOnly) return;
    /* 已在该格编辑中且非键入重启：保留输入。触屏「再点已选格进编辑」之后
       紧随的合成 dblclick 会再调一次 startEdit，不能把编辑值重置回去 */
    const ed = editingRef.current;
    if (initial === undefined && ed && ed.r === r && ed.c === c) return;
    /* src='cell'：布局副作用据此把焦点交给单元格输入框；
       值经 origRow 读原始行，排序/筛选态下双击表头行才不会取错 */
    setEditing({ r, c, value: initial ?? grid[origRow(r)]?.[c] ?? '', src: 'cell' });
    setAnchor({ r, c });
    setFocus({ r, c });
  }, [readOnly, grid, origRow]);

  /* refocusWrapper=false：blur 路径的提交不抢焦点，焦点去哪由用户的点击决定；
     只有焦点落空（点到不可聚焦处）时才由 blur 回调收回网格 */
  const commitEdit = useCallback((move: 'down' | 'right' | 'none', refocusWrapper = true) => {
    if (!editing) return;
    setCell(editing.r, editing.c, editing.value);
    setEditing(null);
    if (move === 'down') moveFocus(1, 0);
    if (move === 'right') moveFocus(0, 1);
    if (refocusWrapper) requestAnimationFrame(() => wrapperRef.current?.focus());
  }, [editing, setCell, moveFocus]);

  const cancelEdit = useCallback(() => {
    setEditing(null);
    requestAnimationFrame(() => wrapperRef.current?.focus());
  }, []);

  useLayoutEffect(() => {
    /* 只接管单元格内发起的编辑；编辑栏发起的（src='bar'）焦点本就在栏里，
       抢走会触发编辑栏 blur → 误提交并关框（打一个字就被提交、退格清空整格的根因） */
    if (editing && editing.src === 'cell') {
      const el = editInputRef.current;
      if (!el) return;
      el.focus();
      /* 程序化 focus 的光标落在文本开头，而键入进入编辑时首字符已代入 value：
         不把光标挪到末尾，第二个字符会插到最前（输入 "20" 得 "02"）。
         F2/双击进入编辑同样落到末尾（Excel F2 语义）。 */
      const end = el.value.length;
      el.setSelectionRange(end, end);
    }
  }, [editing?.r, editing?.c, editing?.src]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- 剪贴板 ---- */
  /* 双 MIME 写入：text/html 携带表格结构（多行单元格在网格/Excel 间往返不散架），
     text/html 写入失败或环境不支持时回退纯文本 */
  const writeClipboard = useCallback((text: string, html?: string) => {
    const viaProxy = () => {
      const proxy = proxyRef.current;
      if (proxy) {
        proxy.value = text;
        proxy.select();
        document.execCommand('copy');
        proxy.value = '';
      }
    };
    const nc = navigator.clipboard;
    if (html && nc?.write && typeof ClipboardItem === 'function') {
      try {
        nc.write([new ClipboardItem({ 'text/plain': text, 'text/html': html })])
          .catch(() => { if (nc.writeText) nc.writeText(text).catch(viaProxy); else viaProxy(); });
        return;
      } catch { /* 构造受限等异常 → 回退纯文本 */ }
    }
    if (nc?.writeText) nc.writeText(text).catch(viaProxy);
    else viaProxy();
  }, []);

  /** 选区矩形 → 原始值块（HTML 通道用；TSV 通道仍走 selectionToTsv 的引号转义） */
  const rangeBlock = (rg: GridRect): string[][] => {
    const rows: string[][] = [];
    for (let r = rg.r1; r <= rg.r2; r++) {
      const row: string[] = [];
      for (let c = rg.c1; c <= rg.c2; c++) row.push(grid[r]?.[c] ?? '');
      rows.push(row);
    }
    return rows;
  };

  /* 多选区复制：各选区 TSV 块顺序拼接（与 Excel 多区复制口径一致），HTML 同步携带 */
  const doCopy = useCallback(
    () => writeClipboard(
      allRangesRef.current.map(rg => selectionToTsv(grid, rg)).join(''),
      allRangesRef.current.map(rg => blockToHtml(rangeBlock(rg))).join(''),
    ),
    [writeClipboard, grid],
  );

  const doCut = useCallback(() => {
    if (readOnly || viewTransformed) return;
    writeClipboard(
      allRangesRef.current.map(rg => selectionToTsv(grid, rg)).join(''),
      allRangesRef.current.map(rg => blockToHtml(rangeBlock(rg))).join(''),
    );
    commitGrid(allRangesRef.current.reduce((g, rg) => clearCells(g, rg), grid));
  }, [readOnly, viewTransformed, writeClipboard, grid, commitGrid]);

  const applyPasteText = useCallback((text: string, html?: string) => {
    if (readOnly || viewTransformed || !text) return;
    const plain = text.replace(/\r\n?/g, '\n');
    let block = html ? parseHtmlTable(html) : null;
    if (!block) {
      /* 纯文本无制表符的多行内容 + 单格目标 → 整段（含换行）写入一格，不拆行覆盖下方；
         带制表符或多格目标仍按表格块解析（列/区块粘贴语义不变，可先选好目标区再粘贴拆行） */
      const rg = rectRef.current;
      const singleCell = rg.r1 === rg.r2 && rg.c1 === rg.c2;
      block = (!plain.includes('\t') && plain.includes('\n') && singleCell)
        ? [[plain]]
        : parseClipboardTable(plain);
    }
    commitGrid(setCells(grid, rectRef.current, block));
    setExtraRanges([]); // 粘贴后选区收拢到主选区
  }, [readOnly, viewTransformed, grid, commitGrid]);

  /* 键盘 Ctrl+V 不在此拦截（那要走 readText，浏览器必弹授权框）：
     放行给原生 paste 事件，由 onWrapperPaste 免权限接住 */
  const doPaste = useCallback(() => {
    if (readOnly) return;
    const viaProxy = () => proxyRef.current?.focus();
    clipboardReadPermissionState().then((state) => {
      if (state === 'granted') navigator.clipboard.readText().then(applyPasteText).catch(viaProxy);
      else viaProxy();
    });
  }, [readOnly, viewTransformed, applyPasteText]);

  /* 原生 paste 事件（Ctrl+V 落在网格上时浏览器派发，clipboardData 免权限） */
  const onWrapperPaste = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    /* 编辑态：粘贴交给单元格输入框/编辑栏的默认行为 */
    if (editing || readOnly) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    applyPasteText(text, e.clipboardData.getData('text/html') || undefined);
  }, [editing, readOnly, applyPasteText]);

  const onProxyPaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    applyPasteText(e.clipboardData.getData('text/plain'), e.clipboardData.getData('text/html') || undefined);
    requestAnimationFrame(() => wrapperRef.current?.focus());
  }, [applyPasteText]);

  /* ---- 清空选区（Delete/Backspace/右键菜单；多选区逐一清空）/ Ctrl+Enter 铺满 ---- */
  const clearSelection = useCallback(() => {
    if (viewTransformed) return; // 排序/筛选态禁用结构操作（单元格内容编辑仍可用）
    const ranges = allRangesRef.current;
    if (ranges.length === 1 && ranges[0].r1 === ranges[0].r2 && ranges[0].c1 === ranges[0].c2) {
      setCell(ranges[0].r1, ranges[0].c1, '');
      return;
    }
    commitGrid(ranges.reduce((g, rg) => clearCells(g, rg), grid));
  }, [viewTransformed, grid, commitGrid, setCell]);

  const fillSelectionWithValue = useCallback((value: string) => {
    if (viewTransformed) return;
    const fill = (g: string[][], rg: GridRect) => {
      const rows = rg.r2 - rg.r1 + 1;
      const cols = rg.c2 - rg.c1 + 1;
      return setCells(g, rg, Array.from({ length: rows }, () => Array<string>(cols).fill(value)));
    };
    commitGrid(allRangesRef.current.reduce(fill, grid));
  }, [viewTransformed, grid, commitGrid]);

  /* ---- 填充手柄（向下/向上/向右/向左均可；fillInto 支持负方向） ---- */
  /** 指针位置 → 网格内容坐标（原点在行号列右缘、列标行下缘） */
  const gridPoint = useCallback((clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (!vp) return { x: 0, y: 0 };
    const box = vp.getBoundingClientRect();
    return {
      x: clientX - box.left + vp.scrollLeft - ROW_NUM_W,
      y: clientY - box.top + vp.scrollTop - HEADER_H,
    };
  }, []);

  const cellFromPoint = useCallback((clientX: number, clientY: number): CellPos => {
    const vp = viewportRef.current;
    if (!vp) return { r: 0, c: 0 };
    const { x, y } = gridPoint(clientX, clientY);
    const r = rowAtY(y);
    let c = totalCols - 1;
    for (let i = 0; i < totalCols; i++) {
      if (x < colLeft[i + 1]) { c = i; break; }
    }
    return { r, c };
  }, [gridPoint, rowAtY, colLeft, totalCols]);

  /* 拖拽一律走 Pointer 事件系：Android WebView 只为 tap 合成鼠标事件，拖拽无
     mousemove——pointermove 天然覆盖鼠标与触屏（触屏需 touch-action:none 配合），
     pointercancel 覆盖「拖拽中被系统接管（如滚动）」的清理 */

  const beginFillDrag = useCallback((e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (readOnly || viewTransformed) return;
    const sourceRect = rect;
    fillRectRef.current = sourceRect;
    setFillDrag(sourceRect);
    const onMove = (ev: PointerEvent) => {
      const p = cellFromPoint(ev.clientX, ev.clientY);
      const target: GridRect = {
        r1: Math.min(sourceRect.r1, p.r), r2: Math.max(sourceRect.r2, p.r),
        c1: Math.min(sourceRect.c1, p.c), c2: Math.max(sourceRect.c2, p.c),
      };
      fillRectRef.current = target;
      setFillDrag(target);
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = () => {
      cleanup();
      const target = fillRectRef.current;
      fillRectRef.current = null;
      setFillDrag(null);
      if (target && !sameRect(target, sourceRect)) {
        const source: string[][] = [];
        for (let r = sourceRect.r1; r <= sourceRect.r2; r++) {
          const row: string[] = [];
          for (let c = sourceRect.c1; c <= sourceRect.c2; c++) row.push(grid[r]?.[c] ?? '');
          source.push(row);
        }
        const values = fillInto(source, sourceRect.r1, sourceRect.c1,
          target.r1, target.c1, target.r2 - target.r1 + 1, target.c2 - target.c1 + 1);
        commitGrid(setCells(grid, target, values));
      }
      refocusGridSoon();
    };
    const onCancel = () => {
      cleanup();
      fillRectRef.current = null;
      setFillDrag(null);
      refocusGridSoon();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [readOnly, viewTransformed, rect, grid, cellFromPoint, commitGrid, refocusGridSoon]);

  /* ---- 拖拽框选：单元格上按下后按住移动扩展选区（Excel 习惯） ---- */
  const beginDragSelect = useCallback((start: CellPos, extend: boolean) => {
    if (extend) {
      setFocus(start);
      requestAnimationFrame(() => wrapperRef.current?.focus());
      return;
    }
    setAnchor(start);
    setFocus(start);
    dragSelectingRef.current = true;
    const onMove = (ev: PointerEvent) => {
      if (!dragSelectingRef.current) return;
      setFocus(cellFromPoint(ev.clientX, ev.clientY));
    };
    const cleanup = () => {
      dragSelectingRef.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = () => { cleanup(); refocusGridSoon(); };
    const onCancel = () => { cleanup(); refocusGridSoon(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [cellFromPoint, refocusGridSoon]);

  /* ---- 触屏选区延展把手：从选区右下角圆点拖出新对角（桌面拖框选的等价物，
     Sheets 移动端同款交互）；touch-action:none 让兼容鼠标事件流复用 mouse 监听 ---- */
  const beginSelectionDrag = useCallback((e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const onMove = (ev: PointerEvent) => {
      setFocus(cellFromPoint(ev.clientX, ev.clientY));
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = () => { cleanup(); refocusGridSoon(); };
    const onCancel = () => { cleanup(); refocusGridSoon(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [cellFromPoint, refocusGridSoon]);

  /* ---- Ctrl+点选/拖拽：向附加选区追加（最后一个元素是正在拖的区） ---- */
  const beginExtraDrag = useCallback((start: CellPos) => {
    setExtraRanges(ers => [...ers, { r1: start.r, c1: start.c, r2: start.r, c2: start.c }]);
    const onMove = (ev: PointerEvent) => {
      const p = cellFromPoint(ev.clientX, ev.clientY);
      const next: GridRect = {
        r1: Math.min(start.r, p.r), c1: Math.min(start.c, p.c),
        r2: Math.max(start.r, p.r), c2: Math.max(start.c, p.c),
      };
      setExtraRanges(ers => {
        if (ers.length === 0) return ers;
        const lastRg = ers[ers.length - 1];
        return sameRect(lastRg, next) ? ers : [...ers.slice(0, -1), next];
      });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = () => { cleanup(); refocusGridSoon(); };
    const onCancel = () => { cleanup(); refocusGridSoon(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [cellFromPoint, refocusGridSoon]);

  /* ---- 列/行拖拽重排：列标/行号按下后拖动，松手按落点二选一 ----
     落在列/行中部 = 与该列/行互换；落在列间/行间网格线热区内 = 插入式移动（源位抽走、
     其余顺移，目标线高亮）。移动阈值 4px 区分「点击选择」（mousedown 已完成）与「拖拽」；
     排序/筛选态禁用（结构操作）。落点记在闭包局部（onMove/onUp 是不同原生事件，
     不依赖渲染刷新）；手调列宽跟随内容走 */
  const beginColSwapDrag = useCallback((c: number, e: React.PointerEvent) => {
    if (readOnly || viewTransformed) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let target: { mode: 'swap' | 'insert'; to: number } | null = null;
    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.abs(ev.clientX - startX) < 4 && Math.abs(ev.clientY - startY) < 4) return;
        active = true;
        document.body.style.cursor = 'grabbing';
      }
      const { x } = gridPoint(ev.clientX, ev.clientY);
      const cur = cellFromPoint(ev.clientX, ev.clientY).c;
      let mode: 'swap' | 'insert' = 'swap';
      let to = cur;
      if (x - colLeft[cur] <= COL_LINE_EDGE) { mode = 'insert'; to = cur; }
      else if (colLeft[cur + 1] - x <= COL_LINE_EDGE) { mode = 'insert'; to = cur + 1; }
      if (mode === 'insert') to = Math.min(to, dataCols); // 插入边界钳在数据列内
      target = { mode, to };
      setSwapDrag(d => (d && d.kind === 'col' && d.mode === mode && d.to === to ? d : { kind: 'col', mode, from: c, to }));
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = () => {
      cleanup();
      document.body.style.cursor = '';
      setSwapDrag(null);
      const drop = target;
      if (active && drop) {
        if (editingRef.current) commitEdit('none'); // 结构变化前先落盘未完编辑
        if (drop.mode === 'swap' && drop.to !== c) {
          commitGrid(swapCols(grid, c, drop.to));
          if (manualWidths) {
            const widths = manualWidths.slice();
            while (widths.length <= Math.max(c, drop.to)) widths.push(AUTO_W);
            const t = widths[c];
            widths[c] = widths[drop.to];
            widths[drop.to] = t;
            onWidthsChange(widths);
          }
          setAnchor({ r: 0, c: drop.to }); // 选区跟随：拖动的内容已在此
          setFocus({ r: Math.max(totalRows - 1, 0), c: drop.to });
        } else if (drop.mode === 'insert') {
          const dest = drop.to > c ? drop.to - 1 : drop.to; // 源列抽走后的实际落位
          const moved = moveCol(grid, c, drop.to);
          if (dest !== c && moved !== grid) {
            commitGrid(moved);
            if (manualWidths) {
              const widths = manualWidths.slice();
              while (widths.length <= Math.max(c, dest)) widths.push(AUTO_W);
              const [w] = widths.splice(c, 1);
              widths.splice(dest, 0, w);
              onWidthsChange(widths);
            }
            setAnchor({ r: 0, c: dest });
            setFocus({ r: Math.max(totalRows - 1, 0), c: dest });
          }
        }
      }
      refocusGridSoon();
    };
    const onCancel = () => {
      cleanup();
      document.body.style.cursor = '';
      setSwapDrag(null);
      refocusGridSoon();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [readOnly, viewTransformed, gridPoint, cellFromPoint, colLeft, dataCols, grid, commitGrid,
    manualWidths, onWidthsChange, totalRows, editingRef, commitEdit, refocusGridSoon]);

  const beginRowSwapDrag = useCallback((r: number, e: React.PointerEvent) => {
    if (readOnly || viewTransformed) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let target: { mode: 'swap' | 'insert'; to: number } | null = null;
    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.abs(ev.clientX - startX) < 4 && Math.abs(ev.clientY - startY) < 4) return;
        active = true;
        document.body.style.cursor = 'grabbing';
      }
      const { y } = gridPoint(ev.clientX, ev.clientY);
      const cur = cellFromPoint(ev.clientX, ev.clientY).r;
      let mode: 'swap' | 'insert' = 'swap';
      let to = cur;
      if (y - rowTops[cur] <= ROW_LINE_EDGE) { mode = 'insert'; to = cur; }
      else if (rowTops[cur + 1] - y <= ROW_LINE_EDGE) { mode = 'insert'; to = cur + 1; }
      if (mode === 'insert') to = Math.min(to, dataRows); // 插入边界钳在数据行内
      target = { mode, to };
      setSwapDrag(d => (d && d.kind === 'row' && d.mode === mode && d.to === to ? d : { kind: 'row', mode, from: r, to }));
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = () => {
      cleanup();
      document.body.style.cursor = '';
      setSwapDrag(null);
      const drop = target;
      if (active && drop) {
        if (editingRef.current) commitEdit('none');
        if (drop.mode === 'swap' && drop.to !== r) {
          commitGrid(swapRows(grid, r, drop.to));
          setAnchor({ r: drop.to, c: 0 });
          setFocus({ r: drop.to, c: Math.max(dataCols - 1, 0) });
        } else if (drop.mode === 'insert') {
          const dest = drop.to > r ? drop.to - 1 : drop.to;
          const moved = moveRow(grid, r, drop.to);
          if (dest !== r && moved !== grid) {
            commitGrid(moved);
            setAnchor({ r: dest, c: 0 });
            setFocus({ r: dest, c: Math.max(dataCols - 1, 0) });
          }
        }
      }
      refocusGridSoon();
    };
    const onCancel = () => {
      cleanup();
      document.body.style.cursor = '';
      setSwapDrag(null);
      refocusGridSoon();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [readOnly, viewTransformed, gridPoint, cellFromPoint, dataRows, dataCols, grid, commitGrid,
    editingRef, commitEdit, refocusGridSoon]);

  /* ---- 列宽拖拽（拖动中本地预览，松手提交 onWidthsChange） ---- */
  const beginColResize = useCallback((c: number, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startUnits = colUnits[c];
    const calc = (ev: PointerEvent) => Math.max(MIN_COL_UNITS, Math.round(startUnits + (ev.clientX - startX) / PX_PER_UNIT));
    const onMove = (ev: PointerEvent) => setWidthDrag({ c, units: calc(ev) });
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = (ev: PointerEvent) => {
      cleanup();
      const units = calc(ev);
      setWidthDrag(null);
      if (units !== startUnits) {
        const next = [...(manualWidths ?? colUnits)];
        next[c] = units;
        onWidthsChange(next);
      }
      refocusGridSoon();
    };
    const onCancel = () => {
      cleanup();
      setWidthDrag(null);
      refocusGridSoon();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [colUnits, manualWidths, onWidthsChange, refocusGridSoon]);

  const resetColWidth = useCallback((c: number) => {
    const next = [...(manualWidths ?? [])];
    next[c] = AUTO_W;
    onWidthsChange(next);
  }, [manualWidths, onWidthsChange]);

  /* ---- 行高拖拽（行号底部边缘，与列宽拖拽同一套交互）；拖动中本地预览，松手提交 ---- */
  const beginRowResize = useCallback((r: number, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!onRowHeightsChange) return;
    const startY = e.clientY;
    const startH = rowHeightOf(r);
    const calc = (ev: PointerEvent) =>
      Math.max(MIN_ROW_H, Math.min(MAX_ROW_H, Math.round(startH + (ev.clientY - startY))));
    const onMove = (ev: PointerEvent) => setRowHeightDrag({ r, h: calc(ev) });
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    const onUp = (ev: PointerEvent) => {
      cleanup();
      const h = calc(ev);
      setRowHeightDrag(null);
      if (h !== startH) {
        const next = [...(manualRowHeights ?? [])];
        while (next.length <= r) next.push(0);
        next[r] = h;
        onRowHeightsChange(next);
      }
      refocusGridSoon();
    };
    const onCancel = () => {
      cleanup();
      setRowHeightDrag(null);
      refocusGridSoon();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }, [onRowHeightsChange, rowHeightOf, manualRowHeights, refocusGridSoon]);

  const resetRowHeight = useCallback((r: number) => {
    if (!onRowHeightsChange) return;
    const next = [...(manualRowHeights ?? [])];
    while (next.length <= r) next.push(0);
    next[r] = 0;
    onRowHeightsChange(next);
  }, [onRowHeightsChange, manualRowHeights]);

  /* ---- 触屏步进替代（拖拽重排/列宽行高把手的非拖拽等价物，进长按菜单） ---- */
  const moveRowOp = useCallback((r: number, delta: number) => {
    if (readOnly || viewTransformed) return;
    const to = r + delta;
    if (to < 0 || to >= dataRows) return;
    if (editingRef.current) commitEdit('none');
    commitGrid(moveRow(grid, r, to));
    setAnchor({ r: to, c: 0 });
    setFocus({ r: to, c: Math.max(dataCols - 1, 0) });
  }, [readOnly, viewTransformed, dataRows, dataCols, grid, commitGrid, commitEdit]);

  const moveColOp = useCallback((c: number, delta: number) => {
    if (readOnly || viewTransformed) return;
    const to = c + delta;
    if (to < 0 || to >= dataCols) return;
    if (editingRef.current) commitEdit('none');
    const moved = moveCol(grid, c, to);
    if (moved === grid) return;
    commitGrid(moved);
    if (manualWidths) { // 手调列宽跟随内容走（相邻互换）
      const widths = manualWidths.slice();
      while (widths.length <= Math.max(c, to)) widths.push(AUTO_W);
      const w = widths[c];
      widths[c] = widths[to];
      widths[to] = w;
      onWidthsChange(widths);
    }
    setAnchor({ r: 0, c: to });
    setFocus({ r: Math.max(totalRows - 1, 0), c: to });
  }, [readOnly, viewTransformed, dataCols, grid, commitGrid, commitEdit, manualWidths, onWidthsChange, totalRows]);

  const stepRowHeight = useCallback((r: number, delta: number) => {
    if (!onRowHeightsChange) return;
    const next = [...(manualRowHeights ?? [])];
    while (next.length <= r) next.push(0);
    next[r] = clamp(rowHeightOf(r) + delta, MIN_ROW_H, MAX_ROW_H);
    onRowHeightsChange(next);
  }, [onRowHeightsChange, manualRowHeights, rowHeightOf]);

  const stepColWidth = useCallback((c: number, delta: number) => {
    const next = [...(manualWidths ?? colUnits)];
    next[c] = clamp(colUnits[c] + delta, MIN_COL_UNITS, FIT_WIDTH_MAX);
    onWidthsChange(next);
  }, [colUnits, manualWidths, onWidthsChange]);

  /* ---- 行列操作（右键行号/列标/单元格） ---- */
  const rowOp = useCallback((kind: 'above' | 'below' | 'delete', r: number) => {
    if (readOnly || viewTransformed) return;
    if (kind === 'above') commitGrid(insertRowAbove(grid, r));
    else if (kind === 'below') commitGrid(insertRowBelow(grid, r));
    else commitGrid(deleteRows(grid, Math.min(rectRef.current.r1, r), Math.max(rectRef.current.r2, r)));
  }, [readOnly, viewTransformed, grid, commitGrid]);

  const colOp = useCallback((kind: 'left' | 'right' | 'delete', c: number) => {
    if (readOnly || viewTransformed) return;
    if (kind === 'left') commitGrid(insertColBefore(grid, c));
    else if (kind === 'right') commitGrid(insertColAfter(grid, c));
    else commitGrid(deleteCols(grid, Math.min(rectRef.current.c1, c), Math.max(rectRef.current.c2, c)));
  }, [readOnly, viewTransformed, grid, commitGrid]);

  const ROW_H_PRESETS = [
    { h: 22, key: 'csv.rowHeightCompact' },
    { h: 28, key: 'csv.rowHeightStandard' },
    { h: 40, key: 'csv.rowHeightRelaxed' },
  ] as const;

  /* 菜单统一以 (x, y) 开定位：桌面走 contextmenu 的 clientX/Y，触屏走长按起点。
     e 可选（长按无事件）；触屏项仅 IS_TOUCH_PRIMARY 注入（拖拽重排/行高列宽把手的
     非拖拽替代，desktop-to-android 硬性规范），桌面菜单保持原样 */
  const openRowMenu = useCallback((r: number, x: number, y: number, e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setExtraRanges([]); // 菜单操作以整行为主选区
    setAnchor({ r, c: 0 });
    setFocus({ r, c: Math.max(dataCols - 1, 0) });
    const orig = origRow(r); // 行结构操作落在原始行；行高按显示行记忆
    setMenu({
      x, y,
      items: [
        { label: t('csv.insertRowAbove'), disabled: readOnly || viewTransformed, onSelect: () => rowOp('above', orig) },
        { label: t('csv.insertRowBelow'), disabled: readOnly || viewTransformed, onSelect: () => rowOp('below', orig) },
        { label: t('csv.deleteRows'), danger: true, disabled: readOnly || viewTransformed, separatorBefore: true, onSelect: () => rowOp('delete', orig) },
        ...(TOUCH ? [
          { label: t('csv.moveRowUp'), disabled: readOnly || viewTransformed || r <= 0, onSelect: () => moveRowOp(r, -1) },
          { label: t('csv.moveRowDown'), disabled: readOnly || viewTransformed || r >= dataRows - 1, onSelect: () => moveRowOp(r, 1) },
          { label: t('csv.growRow'), separatorBefore: true, disabled: !onRowHeightsChange, onSelect: () => stepRowHeight(r, 12) },
          { label: t('csv.shrinkRow'), disabled: !onRowHeightsChange, onSelect: () => stepRowHeight(r, -12) },
        ] : []),
        ...(onRowHChange ? ROW_H_PRESETS.map((p, i) => ({
          label: `${t(p.key)}${rowH === p.h ? ' ✓' : ''}`,
          separatorBefore: i === 0,
          onSelect: () => onRowHChange(p.h),
        })) : []),
        { label: t('csv.resetRowHeight'), disabled: !(manualRowHeights && manualRowHeights[r] > 0), onSelect: () => resetRowHeight(r) },
      ],
    });
  }, [t, rowOp, readOnly, viewTransformed, dataCols, dataRows, rowH, onRowHChange, origRow, manualRowHeights, resetRowHeight,
    TOUCH, moveRowOp, stepRowHeight]);

  const openColMenu = useCallback((c: number, x: number, y: number, e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setExtraRanges([]); // 菜单操作以整列为主选区
    setAnchor({ r: 0, c });
    setFocus({ r: Math.max(dataRows - 1, 0), c });
    setMenu({
      x, y,
      items: [
        { label: sort?.col === c && sort.dir === 'asc' ? t('csv.sortAsc') + ' ✓' : t('csv.sortAsc'), onSelect: () => setSort({ col: c, dir: 'asc' }) },
        { label: sort?.col === c && sort.dir === 'desc' ? t('csv.sortDesc') + ' ✓' : t('csv.sortDesc'), onSelect: () => setSort({ col: c, dir: 'desc' }) },
        { label: t('csv.sortClear'), disabled: !sort, onSelect: () => setSort(null) },
        { label: t('csv.insertColLeft'), separatorBefore: true, disabled: readOnly || viewTransformed, onSelect: () => colOp('left', c) },
        { label: t('csv.insertColRight'), disabled: readOnly || viewTransformed, onSelect: () => colOp('right', c) },
        { label: t('csv.resetColWidth'), disabled: !(manualWidths && manualWidths[c] > 0), onSelect: () => resetColWidth(c) },
        { label: t('csv.deleteCols'), danger: true, disabled: readOnly || viewTransformed, onSelect: () => colOp('delete', c) },
        ...(TOUCH ? [
          /* 移动限数据列内：虚列（网格外的空列）无重排意义 */
          { label: t('csv.moveColLeft'), separatorBefore: true, disabled: readOnly || viewTransformed || c <= 0 || c >= dataCols, onSelect: () => moveColOp(c, -1) },
          { label: t('csv.moveColRight'), disabled: readOnly || viewTransformed || c >= dataCols - 1, onSelect: () => moveColOp(c, 1) },
          { label: t('csv.widenCol'), separatorBefore: true, onSelect: () => stepColWidth(c, 4) },
          { label: t('csv.narrowCol'), disabled: colUnits[c] <= MIN_COL_UNITS, onSelect: () => stepColWidth(c, -4) },
        ] : []),
      ],
    });
  }, [t, colOp, readOnly, viewTransformed, dataRows, dataCols, manualWidths, resetColWidth, sort,
    TOUCH, moveColOp, stepColWidth, colUnits]);

  /* 编辑态右键粘贴：把剪贴板文本插到编辑框光标处（保住未提交的编辑），
     而不是提交后按表格拆行覆盖下方；权限未授予时退回代理路径（下一次 Ctrl+V） */
  const pasteIntoEdit = useCallback((el: HTMLTextAreaElement | null) => {
    const viaProxy = () => proxyRef.current?.focus();
    clipboardReadPermissionState().then((state) => {
      if (state !== 'granted') { viaProxy(); return; }
      navigator.clipboard.readText().then((text) => {
        const ed = editingRef.current;
        const ins = text.replace(/\r\n?/g, '\n');
        if (!ed || !ins) return;
        const start = el?.selectionStart ?? el?.value.length ?? ed.value.length;
        const end = el?.selectionEnd ?? start;
        const nextV = ed.value.slice(0, start) + ins + ed.value.slice(end);
        setEditing(v => (v ? { ...v, value: nextV } : v));
        if (el) requestAnimationFrame(() => el.setSelectionRange(start + ins.length, start + ins.length));
      }).catch(viaProxy);
    });
  }, []);

  /* 单元格右键/长按：剪贴板 + 清空 + 全选/填充（触屏） + 行列操作；点在选区外先把选区收拢到该格。
     右键的正是编辑中的那格时先不提交（粘贴要插回编辑框），其余菜单项执行前先落盘 */
  const openCellMenu = useCallback((r: number, c: number, x: number, y: number, e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    const ed = editingRef.current;
    const editingHere = !!ed && ed.r === r && ed.c === c;
    if (!editingHere && editingRef.current) commitEdit('none');
    /* 右键不移动焦点：此刻 activeElement 还停在编辑框上，据此选对插入目标 */
    const editEl = document.activeElement === formulaInputRef.current ? formulaInputRef.current : editInputRef.current;
    const withCommit = (fn: () => void) => () => { if (editingRef.current) commitEdit('none'); fn(); };
    const inSel = allRanges.some(rg => inRect(rg, r, c));
    if (!inSel) {
      setExtraRanges([]);
      setAnchor({ r, c });
      setFocus({ r, c });
    }
    setMenu({
      x, y,
      items: [
        { label: t('csv.menuCut'), disabled: readOnly || viewTransformed, onSelect: withCommit(() => doCut()) },
        { label: t('csv.menuCopy'), onSelect: withCommit(() => doCopy()) },
        { label: t('csv.menuPaste'), disabled: readOnly || viewTransformed, onSelect: editingHere ? () => pasteIntoEdit(editEl) : withCommit(() => doPaste()) },
        { label: t('csv.menuClear'), disabled: readOnly || viewTransformed, separatorBefore: true, onSelect: withCommit(() => clearSelection()) },
        { label: t('csv.menuSelectAll'), onSelect: () => { setExtraRanges([]); setAnchor({ r: 0, c: 0 }); setFocus({ r: Math.max(totalRows - 1, 0), c: Math.max(dataCols - 1, 0) }); } },
        ...(TOUCH ? [
          /* 填充手柄的触屏替代：先拖选区把手圈住源+目标，再从菜单填充（Excel 填充语义，fillDir 纯复制） */
          { label: t('csv.fillDown'), disabled: readOnly || viewTransformed || rectRef.current.r2 === rectRef.current.r1, separatorBefore: true, onSelect: withCommit(() => commitGrid(fillDir(grid, rectRef.current, 'down'))) },
          { label: t('csv.fillRight'), disabled: readOnly || viewTransformed || rectRef.current.c2 === rectRef.current.c1, onSelect: withCommit(() => commitGrid(fillDir(grid, rectRef.current, 'right'))) },
        ] : []),
        { label: t('csv.insertRowAbove'), separatorBefore: true, disabled: readOnly || viewTransformed, onSelect: withCommit(() => rowOp('above', r)) },
        { label: t('csv.insertRowBelow'), disabled: readOnly || viewTransformed, onSelect: withCommit(() => rowOp('below', r)) },
        { label: t('csv.deleteRows'), danger: true, disabled: readOnly || viewTransformed, onSelect: withCommit(() => rowOp('delete', r)) },
        { label: t('csv.insertColLeft'), separatorBefore: true, disabled: readOnly || viewTransformed, onSelect: withCommit(() => colOp('left', c)) },
        { label: t('csv.insertColRight'), disabled: readOnly || viewTransformed, onSelect: withCommit(() => colOp('right', c)) },
        { label: t('csv.deleteCols'), danger: true, disabled: readOnly || viewTransformed, onSelect: withCommit(() => colOp('delete', c)) },
      ],
    });
  }, [t, allRanges, commitEdit, readOnly, viewTransformed, doCut, doCopy, doPaste, clearSelection, rowOp, colOp, pasteIntoEdit,
    TOUCH, grid, commitGrid, totalRows, dataCols]);

  /* ---- 键盘 ---- */
  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (editing) return; // 编辑态由输入框自己处理
    const meta = e.ctrlKey || e.metaKey;
    const nav: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    if (nav[e.key]) {
      e.preventDefault();
      moveFocus(nav[e.key][0], nav[e.key][1], e.shiftKey);
      return;
    }
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      const rows = Math.max(1, Math.floor(viewH / rowH) - 1);
      moveFocus(e.key === 'PageDown' ? rows : -rows, 0, e.shiftKey);
      return;
    }
    if (e.key === 'Home') { e.preventDefault(); moveFocus(0, -focus.c, e.shiftKey); return; }
    if (e.key === 'End') { e.preventDefault(); moveFocus(0, totalCols - 1 - focus.c, e.shiftKey); return; }
    if (meta && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      setExtraRanges([]);
      setAnchor({ r: 0, c: 0 });
      setFocus({ r: Math.max(totalRows - 1, 0), c: Math.max(dataCols - 1, 0) });
      return;
    }
    if (meta && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); doCopy(); return; }
    if (meta && (e.key === 'x' || e.key === 'X')) { e.preventDefault(); doCut(); return; }
    /* Ctrl+V 不拦截：交给原生 paste 事件 → onWrapperPaste（readText 会弹授权框） */
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearSelection(); return; }
    if (e.key === 'Enter') { e.preventDefault(); moveFocus(1, 0); return; }
    if (e.key === 'Tab') { e.preventDefault(); moveFocus(0, e.shiftKey ? -1 : 1); return; }
    if (e.key === 'F2') { e.preventDefault(); startEdit(focus.r, focus.c); return; }
    if (e.key === 'Escape') { setExtraRanges([]); setFocus(anchor); return; }
    /* 可打印字符直接进入编辑 */
    if (!meta && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      startEdit(focus.r, focus.c, e.key);
    }
  }, [editing, moveFocus, viewH, focus, anchor, totalCols, dataRows, dataCols,
    doCopy, doCut, clearSelection, startEdit]);

  const onEditInputKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!editing) return;
    /* 输入法组词中的 Enter/Tab/Escape 属于 IME（选词、取消组词），不是编辑器命令 */
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      fillSelectionWithValue(editing.value);
      setEditing(null);
      requestAnimationFrame(() => wrapperRef.current?.focus());
      return;
    }
    if (e.key === 'Enter' && e.altKey) {
      /* Alt+Enter：单元格内换行。优先 execCommand（保住输入框撤销栈），
         不可用时手动拼接并在重渲后恢复光标 */
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, '\n')) return;
      const nextV = el.value.slice(0, start) + '\n' + el.value.slice(end);
      setEditing(ed => (ed ? { ...ed, value: nextV } : ed));
      requestAnimationFrame(() => el.setSelectionRange(start + 1, start + 1));
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); commitEdit('down'); return; }
    if (e.key === 'Tab') { e.preventDefault(); commitEdit(e.shiftKey ? 'none' : 'right'); return; }
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
  }, [editing, commitEdit, cancelEdit, fillSelectionWithValue]);

  /* ---- 虚拟滚动窗口 ---- */
  /* 绝对行定位基准：只有列标行在流外留白；表头行（headerOn）是流内 sticky。
     行高逐行可调（manualRowHeights，0/缺省=默认 rowH），rowTops 为行顶位置前缀和，
     行 r 的内容位 = HEADER_H + rowTops[r] */
  const bodyTop = HEADER_H;
  const contentH = HEADER_H + rowTops[totalRows];
  /* 排序/筛选中结构操作禁用，底边/右边控制条一并隐藏 */
  const showCanvasControls = !viewTransformed;
  const addRowBarH = TOUCH ? ADD_ROW_BAR_H_TOUCH : ADD_ROW_BAR_H;
  const addColBarW = TOUCH ? ADD_COL_BAR_W_TOUCH : ADD_COL_BAR_W;
  const wrapperW = Math.max(
    gridWidth + ROW_NUM_W + (showCanvasControls ? addColBarW : 0),
    showCanvasControls ? 300 : 200,
  );
  const wrapperH = contentH + (showCanvasControls ? addRowBarH : 0);
  const first = useMemo(() => {
    let lo = 0, hi = totalRows - 1, ans = 0; // 最大的 r 使 rowTops[r] <= scrollTop
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rowTops[mid] <= scrollTop) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return clamp(ans - OVERSCAN, 0, Math.max(totalRows - 1, 0));
  }, [rowTops, scrollTop, totalRows]);
  const last = useMemo(() => {
    const bottom = scrollTop + viewH;
    let lo = 0, hi = totalRows - 1, ans = totalRows - 1; // 最小的 r 使 rowTops[r+1] >= bottom
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rowTops[mid + 1] >= bottom) { ans = mid; hi = mid - 1; } else lo = mid + 1;
    }
    return clamp(ans + OVERSCAN, 0, Math.max(totalRows - 1, 0));
  }, [rowTops, viewH, scrollTop, totalRows]);
  const rowsToRender = useMemo(() => {
    const arr: number[] = [];
    if (totalRows === 0) return arr; // 筛选零命中：无表头行也无数据行
    for (let r = first; r <= last; r++) {
      if (headerOn && r === 0) continue;
      arr.push(r);
    }
    return arr;
  }, [first, last, headerOn, totalRows]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => setViewH(vp.clientHeight));
    ro.observe(vp);
    setViewH(vp.clientHeight);
    return () => ro.disconnect();
  }, []);

  /* ---- 渲染 ---- */
  const dark = isDarkMode;
  const cellValue = (r: number, c: number) => grid[origRow(r)]?.[c] ?? '';
  const displayText = (v: string) => v.replaceAll('\n', '⏎');
  const px = (c: number) => (widthDrag?.c === c ? widthDrag.units : colUnits[c]) * PX_PER_UNIT + CELL_PAD_X * 2;
  /* 拖拽预览：填充拖拽优先；互换模式的整列/行高亮走 renderCell 的 inPreview 通道，
     插入模式不高亮目标块、只亮网格线（见下方指示线） */
  const swapPreviewRect: GridRect | null = swapDrag?.mode === 'swap'
    ? (swapDrag.kind === 'col'
      ? { r1: 0, r2: totalRows - 1, c1: swapDrag.to, c2: swapDrag.to }
      : { r1: swapDrag.to, r2: swapDrag.to, c1: 0, c2: totalCols - 1 })
    : null;
  const previewRect = fillDrag ?? swapPreviewRect;

  /* 行号样式：互换拖拽中源行号减淡、目标行号蓝底高亮（bg 走单类三元，避免同类工具类冲突） */
  const rowNumBase = 'csv-rownum sticky left-0 shrink-0 border-b border-r flex items-center justify-center text-[10px] tabular-nums';
  const rowNumBg = dark ? 'bg-zinc-800 border-zinc-700 text-zinc-500' : 'bg-zinc-100 border-zinc-200 text-zinc-400';
  const rowNumClsFor = (r: number) => {
    const dragRow = swapDrag?.kind === 'row' ? swapDrag : null;
    return cn(rowNumBase,
      dragRow && dragRow.mode === 'swap' && dragRow.to === r && dragRow.from !== r
        ? (dark ? 'bg-blue-500/30 border-zinc-700 text-blue-200' : 'bg-blue-500/25 border-zinc-200 text-blue-700')
        : rowNumBg,
      dragRow && dragRow.from === r && 'opacity-40');
  };

  const renderCell = (r: number, c: number, header = false) => {
    const v = cellValue(r, c);
    const isActive = r === focus.r && c === focus.c;
    const inSel = allRanges.some(rg => inRect(rg, r, c));
    const inPreview = !!previewRect && r >= previewRect.r1 && r <= previewRect.r2 && c >= previewRect.c1 && c <= previewRect.c2;
    /* 换行模式下按本列宽度估折行数：>1 行的格子用固定行距排版，单行格子仍随行高垂直居中 */
    const wrappedLines = wrap ? estimateWrappedLines(v, colUnits[c]) : 1;
    const lineHeight = wrap && wrappedLines > 1 ? FIT_LINE_H : rowHeightOf(r) - 2;
    const bg = inPreview
      ? (dark ? 'bg-blue-500/30' : 'bg-blue-500/25')
      : inSel
        ? (dark ? 'bg-blue-500/20' : 'bg-blue-500/15')
        : header
          ? (dark ? 'bg-zinc-800' : 'bg-zinc-100')
          : (dark ? (r % 2 ? 'bg-zinc-900' : 'bg-zinc-900/60') : (r % 2 ? 'bg-white' : 'bg-zinc-50/60'));
    return (
      <div
        key={c}
        data-testid={`csv-cell-${r}-${c}`}
        {...bindMenu({
          onLongPress: (pos) => openCellMenu(r, c, pos.x, pos.y),
          onContextMenu: (e) => openCellMenu(r, c, e.clientX, e.clientY, e),
          onPointerDown: (e) => {
            if (e.button !== 0) return;
            if (e.pointerType === 'touch') {
              /* 触屏：按下不动选区（长按菜单依赖现选区），tap 动作延后到
                 compat mousedown；触屏拖拽会滚动网格（pointercancel），无框选 */
              tapInfoRef.current = { r, c, wasActive: rect.r1 === rect.r2 && rect.c1 === rect.c2 && focus.r === r && focus.c === c };
              return;
            }
            /* 桌面鼠标：按下即选择并可拖拽框选 */
            if (editing) commitEdit('none');
            if (e.ctrlKey || e.metaKey) {
              /* Ctrl：已选中的格子 → 收拢为该格重新开始；未选中 → 追加选区（可拖成片） */
              if (allRanges.some(rg => inRect(rg, r, c))) {
                setExtraRanges([]);
                setAnchor({ r, c });
                setFocus({ r, c });
              } else {
                beginExtraDrag({ r, c });
              }
              return;
            }
            if (extraRanges.length) setExtraRanges([]); // 普通点击重新开始选区
            beginDragSelect({ r, c }, e.shiftKey);
          },
          onMouseDown: (e) => {
            /* 触屏 tap（compat mousedown 仅 tap 合成；长按后的合成 mousedown 已被
               bind 吞掉不会到达）：点新格选择；再点已选格 = 进入编辑（双击的触屏
               等价，Sheets 移动端同款）。preventDefault 拦掉默认焦点转移——否则
               编辑框刚聚焦就被 wrapper 抢走焦点 → blur → 提交关闭（桌面双击在
               dblclick 里进编辑，位于所有默认动作之后，无此问题） */
            if (!TOUCH || e.button !== 0) return;
            const p = tapInfoRef.current;
            if (!p || p.r !== r || p.c !== c) return;
            tapInfoRef.current = null;
            if (p.wasActive && !editingRef.current &&
                rect.r1 === rect.r2 && rect.c1 === rect.c2 && focus.r === r && focus.c === c) {
              e.preventDefault();
              startEdit(r, c);
              return;
            }
            if (extraRanges.length) setExtraRanges([]);
            setAnchor({ r, c });
            setFocus({ r, c });
          },
        })}
        onDoubleClick={() => startEdit(r, c)}
        className={cn(
          'csv-cell relative truncate border-b border-r px-2 text-xs shrink-0',
          dark ? 'border-zinc-700/60' : 'border-zinc-200',
          bg,
          header && 'font-semibold',
        )}
        style={{ width: px(c), lineHeight: `${lineHeight}px` }}
      >
        <span
          className={cn('block', wrap && 'whitespace-pre-wrap break-words', NUMERIC_CELL_RE.test(v.trim()) && 'text-right tabular-nums')}
        >
          {wrap ? v : displayText(v)}
        </span>
        {isActive && !editing && (
          <span className={cn('pointer-events-none absolute inset-0 border-2', dark ? 'border-blue-400' : 'border-blue-500')} />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-w-0 overflow-hidden">
      {/* 编辑栏：地址框 + 内容输入 + 表头开关（触屏：行高与字号加大，按钮热区 ≥48px） */}
      <div className={cn('flex items-stretch border-b shrink-0 text-xs', TOUCH && 'min-h-[48px]',
        dark ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-200 bg-zinc-100')}>
        <div
          className={cn('w-14 flex items-center justify-center border-r shrink-0 tabular-nums',
            dark ? 'border-zinc-700 text-zinc-400' : 'border-zinc-200 text-zinc-500')}
          title={t('csv.formulaAria')}
        >
          {single ? cellAddr(focus) : `${cellAddr({ r: rect.r1, c: rect.c1 })}:${cellAddr({ r: rect.r2, c: rect.c2 })}`}
        </div>
        {/* 编辑栏：textarea 承载多行内容（换行编辑时可见、可改），行数多时向下长高（最多 5 行） */}
        <textarea
          ref={formulaInputRef}
          data-testid="csv-formula-input"
          rows={Math.min(5, Math.max(1, (editing ? editing.value : '').split('\n').length))}
          className={cn('flex-1 min-w-0 px-2 py-1.5 bg-transparent outline-none resize-none leading-[20px]',
            TOUCH && 'min-h-[48px]',
            TOUCH && 'text-sm',
            dark ? 'text-zinc-200 placeholder:text-zinc-600' : 'text-zinc-800 placeholder:text-zinc-400')}
          value={editing ? editing.value : displayText(cellValue(focus.r, focus.c))}
          placeholder={t('csv.formulaPlaceholder')}
          readOnly={readOnly}
          /* 点入编辑栏即开启该格编辑（值原样代入，光标位置保留）；他格未完编辑先提交。
             原始值（非 displayText）代入，避免换行显示符 ⏎ 被当真写进数据 */
          onFocus={() => {
            if (readOnly) return;
            const ed = editingRef.current;
            if (ed && (ed.r !== focus.r || ed.c !== focus.c)) commitEdit('none');
            if (!editingRef.current) {
              setEditing({ r: focus.r, c: focus.c, value: cellValue(focus.r, focus.c), src: 'bar' });
            }
          }}
          onChange={(e) => setEditing({ r: focus.r, c: focus.c, value: e.target.value, src: 'bar' })}
          onKeyDown={onEditInputKeyDown}
          onBlur={(e) => {
            /* 焦点移入单元格编辑框＝同一次编辑的两处入口，不提交不关框；
               点去别处才提交，且仅当焦点落空时才把键盘焦点收回网格 */
            if (e.relatedTarget === editInputRef.current) return;
            if (editingRef.current) commitEdit('none', !e.relatedTarget);
          }}
        />
        {/* 自适应表格大小：列宽按内容实测、行高按换行模式下的折行数、并自动开启换行 */}
        <button
          data-testid="csv-autofit-widths"
          className={cn('shrink-0 border-l cursor-pointer transition-colors flex items-center justify-center',
            TOUCH ? 'w-12 min-h-[48px]' : 'px-2.5',
            dark ? 'border-zinc-700 text-zinc-400 hover:text-blue-200' : 'border-zinc-200 text-zinc-500 hover:text-blue-700')}
          title={t('csv.autoFitTable')}
          onClick={() => {
            const widths = estimateColumnWidths(grid, 6, FIT_WIDTH_MAX);
            onWidthsChange(widths);
            if (onRowHeightsChange) {
              onRowHeightsChange(grid.map(row => {
                let lines = 1;
                for (let c = 0; c < row.length; c++) {
                  const v = row[c] ?? '';
                  if (v) lines = Math.max(lines, estimateWrappedLines(v, widths[c] ?? 6));
                }
                return lines <= 1 ? rowH : Math.min(MAX_ROW_H, lines * FIT_LINE_H + 4);
              }));
            }
            onWrapChange?.(true);
          }}
        >
          <StretchHorizontal size={13} />
        </button>
        {/* 换行开关：开启后单元格内容按列宽折行（配合自适应行高） */}
        <button
          data-testid="csv-wrap-toggle"
          className={cn('shrink-0 border-l flex items-center justify-center transition-colors',
            TOUCH ? 'w-12 min-h-[48px] text-sm' : 'px-2.5 text-[11px]',
            dark ? 'border-zinc-700' : 'border-zinc-200',
            wrap
              ? (dark ? 'bg-zinc-700/60 text-blue-300' : 'bg-blue-100 text-blue-700')
              : (dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-700'))}
          title={t('csv.wrapToggle')}
          onClick={() => onWrapChange?.(!wrap)}
        >
          <WrapText size={13} />
        </button>
        {/* 行筛选（视图态，不改数据；生效期间结构操作降级为禁用） */}
        <div
          className={cn('flex items-center gap-1 pl-2 pr-1 shrink-0 border-l',
            dark ? 'border-zinc-700' : 'border-zinc-200')}
          title={viewTransformed ? t('csv.sortFilterLockTip') : undefined}
        >
          <Filter size={11} className={filter ? 'text-blue-400' : (dark ? 'text-zinc-500' : 'text-zinc-400')} />
          <input
            data-testid="csv-filter-input"
            aria-label={t('csv.filterAria')}
            className={cn(TOUCH ? 'w-28 text-sm min-h-[48px]' : 'w-24 text-[11px]',
              'bg-transparent outline-none',
              dark ? 'placeholder:text-zinc-600' : 'placeholder:text-zinc-400')}
            value={filter}
            placeholder={t('csv.filterPlaceholder')}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setFilter('');
              e.stopPropagation(); // 不进网格键盘导航（方向键留在输入框内）
            }}
          />
          {(filter || sort) && (
            <button
              data-testid="csv-view-reset"
              className={cn(TOUCH ? 'p-2.5 min-h-[48px] min-w-[48px]' : 'p-0.5', 'rounded flex items-center justify-center',
                dark ? 'hover:bg-zinc-700 text-zinc-400' : 'hover:bg-zinc-200 text-zinc-500')}
              title={t('csv.sortClear')}
              onClick={() => { setFilter(''); setSort(null); }}
            >
              <X size={11} />
            </button>
          )}
        </div>
        <button
          className={cn('shrink-0 border-l transition-colors flex items-center justify-center',
            TOUCH ? 'min-w-[48px] min-h-[48px] px-2 text-sm' : 'px-2.5 text-[11px]',
            headerOn
              ? (dark ? 'border-zinc-700 bg-zinc-700/60 text-blue-300' : 'border-zinc-200 bg-blue-100 text-blue-700')
              : (dark ? 'border-zinc-700 text-zinc-500 hover:text-zinc-300' : 'border-zinc-200 text-zinc-500 hover:text-zinc-700'))}
          title={t('csv.headerToggle')}
          onClick={() => onHeaderToggle(!headerOn)}
        >
          {t('csv.headerShort')}
        </button>
      </div>

      {/* 滚动视口 */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-auto relative select-none"
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div
          ref={wrapperRef}
          tabIndex={0}
          role="grid"
          aria-label={t('csv.viewAria')}
          className={cn('relative outline-none', dark ? 'bg-zinc-900 text-zinc-200' : 'bg-white text-zinc-800')}
          style={{ width: wrapperW, height: wrapperH }}
          onKeyDown={onKeyDown}
          onPaste={onWrapperPaste}
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* 列标行（sticky 顶）；宽度只覆盖表格区，不压住右侧追加列条 */}
          <div className="sticky top-0 z-30 flex" style={{ width: ROW_NUM_W + gridWidth, height: HEADER_H }}>
            <div
              className={cn(rowNumBase, rowNumBg, 'z-40')}
              style={{ width: ROW_NUM_W, height: HEADER_H }}
            >
              #
            </div>
            {Array.from({ length: totalCols }, (_, c) => (
              <div
                key={c}
                data-testid={`csv-colhead-${c}`}
                {...bindMenu({
                  onLongPress: (pos) => openColMenu(c, pos.x, pos.y),
                  onContextMenu: (e) => openColMenu(c, e.clientX, e.clientY, e),
                  onPointerDown: (e) => {
                    if (e.button === 0 && !(e.target as HTMLElement).classList.contains('cursor-col-resize')) {
                      setAnchor({ r: 0, c });
                      setFocus({ r: Math.max(totalRows - 1, 0), c });
                      beginColSwapDrag(c, e);
                    }
                  },
                })}
                className={cn('csv-colhead relative shrink-0 border-b border-r flex items-center justify-center text-[11px] font-medium',
                  dark ? 'border-zinc-700' : 'border-zinc-200',
                  swapDrag?.kind === 'col' && swapDrag.mode === 'swap' && swapDrag.to === c && swapDrag.from !== c
                    ? (dark ? 'bg-blue-500/30 text-blue-200' : 'bg-blue-500/25 text-blue-800')
                    : (dark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-500'),
                  swapDrag?.kind === 'col' && swapDrag.from === c && 'opacity-40')}
                title={!readOnly && !viewTransformed ? t('csv.swapColTip') : undefined}
                style={{ width: px(c), height: HEADER_H, touchAction: 'none' }}
              >
                {colLabel(c)}
                {sort?.col === c && (
                  <span className="ml-0.5 text-[8px] leading-none">{sort.dir === 'asc' ? '▲' : '▼'}</span>
                )}
                <span
                  className={cn('absolute right-0 top-0 h-full cursor-col-resize',
                    TOUCH ? 'w-2.5' : 'w-[5px]',
                    dark ? 'hover:bg-blue-500/50' : 'hover:bg-blue-500/40')}
                  onPointerDown={(e) => beginColResize(c, e)}
                  onDoubleClick={(e) => { e.stopPropagation(); resetColWidth(c); }}
                />
              </div>
            ))}
          </div>

          {/* 数据首行作表头（sticky 第二层，特殊高亮行：底色区分 + 加粗，可选中/编辑/右键） */}
          {headerOn && (
            <div
              className={cn('sticky z-20 flex', dark ? 'bg-zinc-800' : 'bg-zinc-100')}
              style={{ top: HEADER_H, width: ROW_NUM_W + gridWidth, height: rowHeightOf(0) }}
            >
              <div
                {...bindMenu({
                  onLongPress: (pos) => openRowMenu(0, pos.x, pos.y),
                  onContextMenu: (e) => openRowMenu(0, e.clientX, e.clientY, e),
                  onPointerDown: (e) => {
                    if (e.button === 0) { setAnchor({ r: 0, c: 0 }); setFocus({ r: 0, c: Math.max(dataCols - 1, 0) }); wrapperRef.current?.focus(); beginRowSwapDrag(0, e); }
                  },
                })}
                className={rowNumClsFor(0)}
                style={{ width: ROW_NUM_W, height: rowHeightOf(0), touchAction: 'none' }}
                title={!readOnly && !viewTransformed ? t('csv.swapRowTip') : undefined}
              >
                1
                <span
                  className={cn('absolute bottom-0 left-0 right-0 cursor-row-resize',
                    TOUCH ? 'h-2.5' : 'h-[5px]',
                    dark ? 'hover:bg-blue-500/50' : 'hover:bg-blue-500/40')}
                  onPointerDown={(e) => beginRowResize(0, e)}
                  onDoubleClick={(e) => { e.stopPropagation(); resetRowHeight(0); }}
                />
              </div>
              {Array.from({ length: totalCols }, (_, c) => renderCell(0, c, true))}
            </div>
          )}

          {/* 数据行（虚拟滚动，仅渲染可视窗口） */}
          {rowsToRender.map(r => (
            <div key={r} className="csv-row absolute flex" style={{ top: bodyTop + rowTops[r], height: rowHeightOf(r) }}>
              <div
                {...bindMenu({
                  onLongPress: (pos) => openRowMenu(r, pos.x, pos.y),
                  onContextMenu: (e) => openRowMenu(r, e.clientX, e.clientY, e),
                  onPointerDown: (e) => {
                    if (e.button === 0) { setAnchor({ r, c: 0 }); setFocus({ r, c: Math.max(dataCols - 1, 0) }); beginRowSwapDrag(r, e); }
                  },
                })}
                className={rowNumClsFor(r)}
                style={{ width: ROW_NUM_W, height: rowHeightOf(r), touchAction: 'none' }}
                title={viewTransformed
                  ? t('csv.filteredShape', { shown: viewOrder.length - (headerOn ? 1 : 0), total: dataRows - (headerOn ? 1 : 0) })
                  : (!readOnly ? t('csv.swapRowTip') : undefined)}
              >
                {origRow(r) + 1}
                <span
                  className={cn('absolute bottom-0 left-0 right-0 cursor-row-resize',
                    TOUCH ? 'h-2.5' : 'h-[5px]',
                    dark ? 'hover:bg-blue-500/50' : 'hover:bg-blue-500/40')}
                  onPointerDown={(e) => beginRowResize(r, e)}
                  onDoubleClick={(e) => { e.stopPropagation(); resetRowHeight(r); }}
                />
              </div>
              {Array.from({ length: totalCols }, (_, c) => renderCell(r, c))}
            </div>
          ))}

          {/* 右侧追加列：贴在最后一列外边，数量可自定义 */}
          {showCanvasControls && (
            <div
              data-testid="csv-add-cols-bar"
              className={cn('absolute border-l p-1',
                dark ? 'border-zinc-700/70' : 'border-zinc-200')}
              style={{ left: ROW_NUM_W + gridWidth, top: 0, width: addColBarW, height: contentH }}
            >
              <div
                className={cn('sticky top-2 flex flex-col items-stretch gap-1 rounded-md border',
                  TOUCH ? 'p-1.5' : 'p-1',
                  dark ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-200 bg-zinc-50')}
              >
                <span
                  className={cn('self-center tracking-[0.2em]',
                    TOUCH ? 'text-xs leading-4' : 'text-[11px] leading-[14px]',
                    dark ? 'text-zinc-400' : 'text-zinc-500')}
                  style={{ writingMode: 'vertical-rl' }}
                >
                  {t('csv.addColsPrefix')}
                </span>
                <input
                  data-testid="csv-add-cols-input"
                  type="number"
                  min={1}
                  max={MAX_ADD_COLS}
                  step={1}
                  inputMode="numeric"
                  aria-label={t('csv.addColsAria')}
                  value={addColsText}
                  disabled={readOnly}
                  onChange={(e) => setAddColsText(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') { e.preventDefault(); addCanvasCols(); }
                  }}
                  className={cn('w-full min-w-0 rounded border px-0.5 text-center tabular-nums outline-none',
                    '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
                    TOUCH ? 'h-9 text-sm' : 'h-6 text-[11px]',
                    dark ? 'border-zinc-600 bg-zinc-900 text-zinc-200 focus:border-blue-400' : 'border-zinc-300 bg-white text-zinc-800 focus:border-blue-500',
                    readOnly && 'opacity-50')}
                />
                <span
                  className={cn('self-center tracking-[0.2em]',
                    TOUCH ? 'text-xs leading-4' : 'text-[11px] leading-[14px]',
                    dark ? 'text-zinc-400' : 'text-zinc-500')}
                  style={{ writingMode: 'vertical-rl' }}
                >
                  {t('csv.addColsSuffix')}
                </span>
                <button
                  data-testid="csv-add-cols-button"
                  type="button"
                  disabled={readOnly}
                  aria-label={t('csv.addConfirm')}
                  onClick={addCanvasCols}
                  className={cn('flex w-full items-center justify-center rounded transition-colors',
                    TOUCH ? 'h-9' : 'h-6',
                    readOnly
                      ? 'opacity-40 cursor-not-allowed'
                      : (dark ? 'bg-blue-500/20 text-blue-200 hover:bg-blue-500/30' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'))}
                >
                  <Plus size={TOUCH ? 14 : 12} />
                </button>
              </div>
            </div>
          )}

          {/* 底部追加行：贴在最后一行外边；与右侧控制条组成 L 形，始终在表格外侧 */}
          {showCanvasControls && (
            <div
              data-testid="csv-add-rows-bar"
              className={cn('absolute flex items-center gap-1 border-t px-2',
                dark ? 'border-zinc-700/70 bg-zinc-800/30' : 'border-zinc-200 bg-zinc-50/60')}
              style={{ left: 0, top: contentH, width: wrapperW, height: addRowBarH }}
            >
              <span className={cn('shrink-0 whitespace-nowrap',
                TOUCH ? 'text-sm' : 'text-[11px]',
                dark ? 'text-zinc-500' : 'text-zinc-400')}>
                {t('csv.addRowsPrefix')}
              </span>
              <input
                data-testid="csv-add-rows-input"
                type="number"
                min={1}
                max={MAX_ADD_ROWS}
                step={1}
                inputMode="numeric"
                aria-label={t('csv.addRowsAria')}
                value={addRowsText}
                disabled={readOnly}
                onChange={(e) => setAddRowsText(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') { e.preventDefault(); addCanvasRows(); }
                }}
                className={cn('shrink-0 rounded border px-1 text-center tabular-nums outline-none',
                  TOUCH ? 'h-9 w-20 text-sm' : 'h-6 w-12 text-[11px]',
                  dark ? 'border-zinc-600 bg-zinc-900 text-zinc-200 focus:border-blue-400' : 'border-zinc-300 bg-white text-zinc-800 focus:border-blue-500',
                  readOnly && 'opacity-50')}
              />
              <span className={cn('shrink-0 whitespace-nowrap',
                TOUCH ? 'text-sm' : 'text-[11px]',
                dark ? 'text-zinc-500' : 'text-zinc-400')}>
                {t('csv.addRowsSuffix')}
              </span>
              <button
                data-testid="csv-add-rows-button"
                type="button"
                disabled={readOnly}
                aria-label={t('csv.addConfirm')}
                onClick={addCanvasRows}
                className={cn('flex shrink-0 items-center justify-center rounded transition-colors',
                  TOUCH ? 'h-9 w-9' : 'h-6 w-6',
                  readOnly
                    ? 'opacity-40 cursor-not-allowed'
                    : (dark ? 'bg-blue-500/20 text-blue-200 hover:bg-blue-500/30' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'))}
              >
                <Plus size={TOUCH ? 14 : 12} />
              </button>
            </div>
          )}

          {/* 单元格内编辑输入框：textarea 支持 Alt+Enter 换行，行数多时向下增高 */}
          {editing && (
            <textarea
              ref={editInputRef}
              data-testid="csv-edit-input"
              className={cn('absolute z-[25] px-2 outline-none border-2 box-border resize-none leading-[20px]',
                TOUCH ? 'text-sm' : 'text-xs',
                dark ? 'bg-zinc-800 border-blue-400 text-zinc-100' : 'bg-white border-blue-500 text-zinc-900')}
              style={{
                left: ROW_NUM_W + colLeft[editing.c], top: bodyTop + rowTops[editing.r],
                width: px(editing.c),
                minWidth: TOUCH ? 96 : undefined, // 窄列也够拇指输入
                height: Math.max(rowHeightOf(editing.r), editing.value.split('\n').length * FIT_LINE_H + 6),
              }}
              value={editing.value}
              onChange={(e) => setEditing(ed => ed ? { ...ed, value: e.target.value } : ed)}
              onKeyDown={onEditInputKeyDown}
              onBlur={(e) => {
                if (e.relatedTarget === formulaInputRef.current) return; // 转到编辑栏＝同一编辑
                if (editingRef.current) commitEdit('none', !e.relatedTarget);
              }}
              onContextMenu={(e) => {
                /* 触屏保留系统文本选择/编辑菜单（desktop-to-android 规范），仅桌面走右键菜单 */
                if (IS_TOUCH_PRIMARY) return;
                if (editing) openCellMenu(editing.r, editing.c, e.clientX, e.clientY, e);
              }}
            />
          )}

          {/* 填充手柄（仅桌面）：主选区右下角（视觉 8px 方块，外层 14px 透明命中区方便抓取）；
              排序/筛选态与 Ctrl 多选态隐藏（多区填充语义不明确）。
              触屏改为下方选区延展把手 + 单元格菜单的填充项（desktop-to-android 映射） */}
          {!readOnly && !viewTransformed && !TOUCH && extraRanges.length === 0 && (
            <span
              data-testid="csv-fill-handle"
              className="absolute z-[26] cursor-crosshair"
              style={{
                left: ROW_NUM_W + colLeft[rect.c2 + 1] - 8,
                top: bodyTop + rowTops[rect.r2 + 1] - 8,
                width: 14,
                height: 14,
              }}
              onPointerDown={beginFillDrag}
            >
              <span className={cn('absolute bottom-[3px] right-[3px] h-2 w-2', dark ? 'bg-blue-400' : 'bg-blue-500')} />
            </span>
          )}

          {/* 选区延展把手（仅触屏）：选区右下角圆点，拖动改 focus 延展选区（Sheets 移动端同款）。
              编辑中隐藏（让位给单元格输入框）；touch-action:none 让拖动走兼容鼠标事件流 */}
          {!readOnly && TOUCH && !editing && extraRanges.length === 0 && (
            <span
              data-testid="csv-sel-handle"
              role="button"
              aria-label={t('csv.selHandleAria')}
              className="absolute z-[26] cursor-crosshair"
              style={{
                left: ROW_NUM_W + colLeft[rect.c2 + 1] - SEL_HANDLE_HIT / 2,
                top: bodyTop + rowTops[rect.r2 + 1] - SEL_HANDLE_HIT / 2,
                width: SEL_HANDLE_HIT,
                height: SEL_HANDLE_HIT,
                touchAction: 'none',
              }}
              onPointerDown={beginSelectionDrag}
            >
              <span className={cn('absolute bottom-[3px] right-[3px] h-3 w-3 rounded-full border-2',
                dark ? 'bg-blue-400 border-zinc-900' : 'bg-blue-500 border-white')} />
            </span>
          )}

          {/* 插入式移动指示线：悬停列间/行间网格线热区时出现，松手在该线处插入 */}
          {swapDrag?.mode === 'insert' && swapDrag.kind === 'col' && (
            <div
              data-testid="csv-insert-line-col"
              className={cn('absolute z-[35] pointer-events-none w-[2px]', dark ? 'bg-blue-400' : 'bg-blue-500')}
              style={{ left: ROW_NUM_W + colLeft[swapDrag.to] - 1, top: 0, height: contentH }}
            />
          )}
          {swapDrag?.mode === 'insert' && swapDrag.kind === 'row' && (
            <div
              data-testid="csv-insert-line-row"
              className={cn('absolute z-[35] pointer-events-none h-[2px]', dark ? 'bg-blue-400' : 'bg-blue-500')}
              style={{ left: 0, top: bodyTop + rowTops[swapDrag.to] - 1, width: gridWidth + ROW_NUM_W }}
            />
          )}
        </div>
      </div>

      {/* 剪贴板代理：右键菜单粘贴在未授权时聚焦它，下一次原生 Ctrl+V 免权限落进来 */}
      <textarea
        ref={proxyRef}
        data-testid="csv-clipboard-proxy"
        className="fixed opacity-0"
        style={{ left: -9999, top: 0, width: 1, height: 1 }}
        tabIndex={-1}
        aria-hidden
        onPaste={onProxyPaste}
        onKeyDown={(e) => {
          /* 误聚焦时任何非粘贴键都交还焦点，避免键入黑洞 */
          if (!((e.ctrlKey || e.metaKey) && e.key === 'v')) wrapperRef.current?.focus();
        }}
        onChange={() => {}}
      />

      {menu && <ContextMenu menu={menu} isDarkMode={isDarkMode} onClose={() => setMenu(null)} />}
    </div>
  );
});
