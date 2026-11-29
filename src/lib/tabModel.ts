/**
 * 标签页数据模型（纯定义 + 工厂）：
 * FileTab 是单个标签页的完整状态；工厂函数集中在此，
 * 保证「新建 / 会话恢复 / 网址导入」等各入口产出的标签字段一致。
 */
import type { SessionMdView } from './session';
import type { LineEnding } from './lineEndings';
import { SAMPLE_CODE } from './welcomeContent';

/* markdown 标签页的视图模式：编辑 / 分屏（左预览右源码）/ 预览（持久化词汇表定义于 lib/session） */
export type MdViewMode = SessionMdView;

/** csv 标签页的视图模式：网格（缺省，`csvView` 未设即 grid）/ 原文本 */
export type CsvViewMode = 'grid' | 'text';

/** json / yaml 标签页的视图模式：结构树 / 分屏（左树右源码）/ 原文本（可解析且未超限时默认 tree） */
export type JsonViewMode = 'tree' | 'split' | 'text';

/** csv 页签的会话内 UI 状态（可选字段：缺省时按各自默认值生效） */
export interface CsvTabState {
  /** 网格 / 原文本视图；缺省 grid */
  csvView?: CsvViewMode;
  /** 首行作表头；缺省 true */
  csvHeaderOn?: boolean;
  /** 手动列宽（按列下标；双击列边界恢复自适应后删除该项） */
  csvColWidths?: number[];
  /** 手动行高（按显示行下标，px；0/缺省=默认行高 csvRowH） */
  csvRowHeights?: number[];
  /** 数据行行高（px）；缺省 28 */
  csvRowH?: number;
  /** 单元格内容自动换行；缺省 false */
  csvWrap?: boolean;
  /** 编辑画布最少行数（网格视图追加空白行；只影响视图，不写入内容） */
  csvCanvasRows?: number;
  /** 编辑画布最少列数（网格视图追加空白列；只影响视图，不写入内容） */
  csvCanvasCols?: number;
}

export interface FileTab extends CsvTabState {
  id: string;
  title: string;
  path: string | null;
  handle: FileSystemFileHandle | null;
  content: string;
  originalContent: string;
  language: string;
  isDirty: boolean;
  readOnly: boolean;
  mdView: MdViewMode;
  /** 文件编码（WHATWG label；浏览器保存始终 UTF-8） */
  encoding: string;
  /** 文件是否带 BOM（UTF-8 / UTF-16 写回时保持） */
  bom: boolean;
  /** 当前目标换行符（编辑器内统一 LF，保存时转换） */
  eol: LineEnding;
  /** 磁盘上的原换行符（eol 与其不同即视为有未保存修改） */
  originalEol: LineEnding;
  /** 疑似二进制文件（检测含 NUL），只读预览 */
  binary?: boolean;
  /** 远程标签的内容基线：最近一次 read / write 由桌面带回的哈希，保存时带回做冲突判定。
      本地标签不用（本地由外部文件监听自己比对磁盘） */
  remoteBaseHash?: string;
  /** 大文件（超降级阈值）：关闭语法高亮/小地图等保证流畅 */
  large?: boolean;
  /** 大文件只读分块预览（32~512MB 第二层）：content 恒为空，正文由 LargeFileViewer 分窗读取 */
  largePreview?: boolean;
  /** json / yaml 结构树视图状态（未设时按可解析性与性能闸门取默认） */
  jsonView?: JsonViewMode;
  /** svg 标签页的可视化编辑模式（缺省 false = 纯预览工作台） */
  svgEdit?: boolean;
  /** 互联日志标签：内容由日志环实时喂进来，只读、不落盘、不进会话快照、不能拖成新窗口 */
  linkLog?: boolean;
  /** 待跳转位置（跨文件搜索结果点击打开）：编辑器挂载后执行一次并清除。
      seq 区分同一标签的连续请求，避免相同位置的二连跳被 React 视为无变化 */
  jumpRequest?: { line: number; col: number; seq: number };
}

/** 大文件降级阈值（字符数）：超过即关闭语法高亮、小地图、补全等重计算特性 */
export const LARGE_FILE_CHARS = 2_000_000;

let tabCounter = 0;
export function nextTabId(): string {
  tabCounter += 1;
  return `tab-${Date.now()}-${tabCounter}`;
}

/* 初始 welcome 标签使用固定 id：会话恢复时需要精确识别并让位给快照内容 */
export const INITIAL_WELCOME_ID = 'tab-welcome-initial';

export function makeWelcomeTab(id: string = nextTabId()): FileTab {
  return {
    id,
    title: 'welcome.ts',
    path: null,
    handle: null,
    content: SAMPLE_CODE,
    originalContent: SAMPLE_CODE,
    language: 'typescript',
    isDirty: false,
    readOnly: false,
    mdView: 'edit',
    encoding: 'utf-8',
    bom: false,
    eol: 'lf',
    originalEol: 'lf',
  };
}

export function makeUntitledTab(title: string, content = ''): FileTab {
  return {
    id: nextTabId(),
    title,
    path: null,
    handle: null,
    content,
    originalContent: '',
    language: 'plaintext',
    /* 有内容即视为已编辑：走草稿保存与退出确认，不会被静默丢掉 */
    isDirty: content !== '',
    readOnly: false,
    mdView: 'edit',
    encoding: 'utf-8',
    bom: false,
    eol: 'lf',
    originalEol: 'lf',
  };
}

/** 大文件只读分块预览标签（第二层）：readOnly 恒真，无保存/撤销概念 */
export function makeLargePreviewTab(path: string, title: string, language: string): FileTab {
  return {
    ...makeUntitledTab(title),
    path,
    language,
    readOnly: true,
    largePreview: true,
  };
}

/**
 * 更新说明标签（固定 id）：只读 Markdown 预览文档（更新重启后自动打开 / 关于里重看）。
 * 不落盘、不进会话快照（瞬态文档，useSessionSnapshot 按此 id 排除）；重开时按 id 复用替换。
 */
export const RELEASE_NOTES_TAB_ID = 'tab-release-notes';

export function makeReleaseNotesTab(title: string, content: string): FileTab {
  return {
    id: RELEASE_NOTES_TAB_ID,
    title,
    path: null,
    handle: null,
    content,
    originalContent: content,
    language: 'markdown',
    isDirty: false,
    readOnly: true,
    mdView: 'preview',
    encoding: 'utf-8',
    bom: false,
    eol: 'lf',
    originalEol: 'lf',
  };
}

/**
 * 互联日志标签（固定 id）：把 `linkLog.ts` 那份环缓冲当一份纯文本摊开。
 * 只读 —— 它是"发生了就是发生了"的现场，改一个字就不再是证据；内容随互联动静实时追加，
 * 环到 200 条自己丢掉最旧的，所以这份文本永远只有最近那一段。
 * 与更新文档同一类瞬态标签：不进会话快照（重启后那份是空的，重建不出内容），
 * 也不能拖成新窗口（另一个窗口没有这份环，拖过去就是一份死副本）。
 */
export const LINK_LOG_TAB_ID = 'tab-link-log';

export function makeLinkLogTab(title: string, content: string): FileTab {
  return {
    id: LINK_LOG_TAB_ID,
    title,
    path: null,
    handle: null,
    content,
    /* 基线跟着内容走：日志标签永远不该是「脏」的，它没有"未保存的修改"这个概念 */
    originalContent: content,
    language: 'plaintext',
    isDirty: false,
    readOnly: true,
    mdView: 'edit',
    encoding: 'utf-8',
    bom: false,
    eol: 'lf',
    originalEol: 'lf',
    linkLog: true,
  };
}

/** Ctrl+N 新建：标题序号取自计数器当前值（与 nextTabId 共用计数）；
    content 用于「分享纯文本进来」——同样落成未命名草稿 */
export function makeNewUntitled(content = ''): FileTab {
  return makeUntitledTab(`untitled-${tabCounter + 1}.txt`, content);
}
