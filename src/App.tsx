import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText, X, Plus, FolderOpen, Save, SaveAll, RotateCcw,
  Sun, Moon, SunMoon, Menu, Info, Eye, Pencil, Undo2, Redo2, Search,
  GitCompare, Columns2, History, ChevronRight, ChevronLeft, ChevronDown, Trash2, Settings, Keyboard, FileDown, Link2, PanelLeft, FolderX,
  Table, Code, Braces, Wand2, Printer, RefreshCw, AppWindow, Share2, LayoutTemplate,
} from 'lucide-react';
import heidIconLight from './assets/heid-icon-light.svg';
import heidIconDark from './assets/heid-icon-dark.svg';
import { cn } from './lib/utils';
import { CodeEditor } from './components/CodeEditor';
import { CsvGridEditor } from './components/CsvGridEditor';
import { JsonTreeViewer } from './components/JsonTreeViewer';
import { LargeFileViewer } from './components/LargeFileViewer';
import { detectDelimiter, delimiterLabel, parseCsv, CSV_GRID_MAX_CHARS, CSV_GRID_MAX_ROWS, type CsvDelimiter } from './lib/csv';
import { kindFromPath, formatStructured, indentFromSettings, TREE_MAX_CHARS, type StructKind } from './lib/jsonTree';
import type { JsonViewMode } from './lib/tabModel';
import { MarkdownPreview, type MarkdownPreviewHandle } from './components/MarkdownPreview';
import { MarkdownOutlineLive } from './components/MarkdownOutline';
import { extractHeadings, type MdHeading } from './lib/markdownOutline';
import { WindowControls } from './components/WindowControls';
import { DiffModal } from './components/DiffModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { AlertDialog } from './components/AlertDialog';
import { NotificationStack } from './components/NotificationStack';
import { OtherPlatformPanel } from './components/OtherPlatformPanel';
import { LinkShareChip } from './components/LinkShareChip';
import { ImageViewer } from './components/ImageViewer';
import { SvgWorkbench } from './components/SvgWorkbench';
import { resolveImageSrc, ImageForbiddenError } from './lib/imageSrc';
import { appAlert, registerAppAlert } from './lib/appAlert';
import { showNotification } from './lib/notifications';
import { savePastedImage, blobToDataUrl, rgbaToPngBlob, collectManagedImages, removedManagedImages, DATA_URI_MAX_BYTES } from './lib/markdownImagePaste';
import { localizeRemoteImages, collectRemoteImages, type LocalizeIo } from './lib/imageLocalize';
import { buildCsvPrintHtml, buildPlainPrintHtml, printHtml } from './lib/printDoc';
import { clampDiffEntries, normalizeCoalesceWindow } from './lib/diffTimeline';
import { useExternalFileWatcher } from './hooks/useExternalFileWatcher';
import { useRemoteFileChanges } from './hooks/useRemoteFileChanges';
import { useOfflineSync } from './hooks/useOfflineSync';
import { isRemotePath } from './lib/remote';
import { IS_ANDROID_APP, IS_TOUCH_PRIMARY, NARROW_QUERY, displayNameFromPath, dirNameOf } from './lib/platform';
import { autoReconnectFromPrefs, autoStartFromPrefs, rememberPeer, startLinkKeepAlive, subscribeLinkStatus, installLinkLogging } from './lib/link';
import { LANGUAGE_LABELS, detectLanguageFromPath } from './lib/codemirror';
import {
  EOL_LABELS, applyLineEnding, normalizeToLf, type LineEnding,
} from './lib/lineEndings';
import { ENCODING_OPTIONS, encodingLabel } from './lib/encoding';
import { clearRecentFiles } from './lib/recentFiles';
import {
  loadSettings, saveSettings, type EditorSettings,
} from './lib/settings';
import { countWords } from './lib/wordCount';
import { translate, resolveSystemLang, type Lang, type MessageKey } from './lib/i18n';
import { I18nProvider, rt, setRuntimeLang } from './lib/i18nContext';
import { deleteDraft, draftKeyForTab } from './lib/drafts';
import { SettingsDialog } from './components/SettingsDialog';
import { DeviceLinkMenuButton, ScanLinkEntry } from './components/DeviceLinkPanel';
import { RemoteTabsSheet } from './components/RemoteTabsSheet';
import { DeviceLinkPage } from './components/DeviceLinkPage';
import type { LinkOfflineInfo } from './components/DeviceLinkSection';
import { UrlImportModal } from './components/UrlImportModal';
import { TemplatePickerDialog, type TemplateCreateArgs } from './components/TemplatePickerDialog';
import { TemplateManagerDialog } from './components/TemplateManagerDialog';
import { FileTreeSidebar, type TreeSyncMark } from './components/FileTreeSidebar';
import { getDirLister, isSvgPath, loadTreeRoot, saveTreeRoot } from './lib/fileTree';
import { resolveCodeTheme } from './lib/editorThemes';
import type { UrlImportResult } from './lib/urlImport';
import { ShortcutHelpDialog } from './components/ShortcutHelpDialog';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useLastPointer } from './hooks/useLastPointer';
import { useLinkHandoff } from './hooks/useLinkHandoff';
import { TabBar } from './components/TabBar';
import { useWindowBootstrap } from './hooks/useWindowBootstrap';
import { applyMove } from './lib/tabDragCore';
import {
  deserializeTab, isSessionPayload, isTabTransferPayload, makeDragId, makeTransferId,
  serializeTab, EV_TAB_ADOPTED, type TabTransferPayload,
} from './lib/tabTransfer';
import {
  beginTabDrag, cancelTabDrag, consumePendingDrag, createDocumentWindow, currentWindowLabel,
  finishTabDrag, listenTabEvent, sendToWindow, windowCount,
} from './lib/windows';
import { loadSessionForLabel, releaseWindowSession, safeLocalStorage } from './lib/sessionWindows';
import { TopAppBar } from './components/mobile/TopAppBar';
import { BottomToolbar } from './components/mobile/BottomToolbar';
import { StatusStrip } from './components/mobile/StatusStrip';
import { TabSheet } from './components/mobile/TabSheet';
import { SaveNameSheet } from './components/mobile/SaveNameSheet';
import { androidCreateDoc, androidWriteUri, formatFileSize, isTauri, writeLocalPath, type RemoteConflict } from './lib/fileIO';
import {
  INITIAL_WELCOME_ID, LINK_LOG_TAB_ID, makeLinkLogTab, makeReleaseNotesTab, makeUntitledTab, makeWelcomeTab,
  RELEASE_NOTES_TAB_ID,
  type FileTab, type MdViewMode,
} from './lib/tabModel';
import { renderLogText, subscribeLinkLog } from './lib/linkLog';
import { LARGE_HISTORY_CHARS } from './lib/tabHistory';
import { useTheme } from './hooks/useTheme';
import { useEditorState } from './hooks/useEditorState';
import { useDiffTimelines } from './hooks/useDiffTimelines';
import { useDiscardConfirm } from './hooks/useDiscardConfirm';
import { useSaveNamePrompt } from './hooks/useSaveNamePrompt';
import { useFileActions } from './hooks/useFileActions';
import { useSessionPersistence } from './hooks/useSessionPersistence';
import { useTabReport } from './hooks/useTabReport';
import { usePlatformIntegration } from './hooks/usePlatformIntegration';
import { closeAllFmtMenus, subscribeFmtMenuOpen, closeAllSelBars, subscribeSelBarOpen } from './lib/fmtMenuBus';
import { usePhoneEdgeSwipes } from './hooks/usePhoneEdgeSwipes';
import { useAppShortcuts } from './hooks/useAppShortcuts';
import { useSplitScroll } from './hooks/useSplitScroll';
import { useShowKbdHints } from './hooks/useHardwareKeyboard';
import { useUpdater } from './hooks/useUpdater';
import { useUpdateNotifications } from './hooks/useUpdateNotifications';
import {
  clearIgnoredVersion, consumeStartupReleaseNotes, FALLBACK_APP_VERSION, fetchLatestJson,
  getIgnoredVersion, isNewerVersion, latestJsonUrlsFor, loadReleaseNotesList,
  maybeSeedCurrentVersionNotes, tauriHttpGetText,
  type StoredReleaseNotes,
} from './lib/update';
import { writeClipboardText } from './lib/fileOps';

/* ---------- App ---------- */

/* H.I.D.E 品牌 >_< 标识（简化自应用图标，随主题变色） */
function HeidMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="108 228 294 104"
      fill="none"
      stroke="currentColor"
      strokeWidth={24}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M120 240 L190 280 L120 320" />
      <line x1="230" y1="310" x2="290" y2="310" />
      <path d="M390 240 L320 280 L390 320" />
    </svg>
  );
}

/* 主菜单/弹层菜单条目统一类：触屏行高 ≥48、字号 sm（桌面保持桌面密度） */
const MENU_ITEM_CLS = IS_TOUCH_PRIMARY
  ? 'mx-1.5 w-[calc(100%-12px)] min-h-[48px] rounded-lg px-3 text-sm font-medium flex items-center gap-2.5 transition-colors'
  : 'mx-1.5 w-[calc(100%-12px)] rounded-lg px-2.5 py-1.5 text-xs font-medium flex items-center gap-2 transition-colors';
const MENU_ITEM_LIGHT_CLS = IS_TOUCH_PRIMARY
  ? 'mx-1.5 w-[calc(100%-12px)] min-h-[48px] rounded-lg px-3 text-sm flex items-center gap-2.5 transition-colors'
  : 'mx-1.5 w-[calc(100%-12px)] rounded-lg px-2.5 py-1.5 text-xs flex items-center gap-2 transition-colors';

export default function App() {
  const { themeMode, setThemeMode, isDarkMode } = useTheme();

  /* 移动端形态：安卓且窄屏（手机）采用专属布局；安卓宽屏（平板）沿用桌面布局 */
  const isNarrow = useMediaQuery(NARROW_QUERY);
  const isPhone = IS_ANDROID_APP && isNarrow;

  /* 快捷键提示可见性：触屏为主（平板）仅接了物理键盘才显示，桌面恒显示 */
  const showKbdHints = useShowKbdHints();

  /* ---- 编辑器设置（弹窗修改即时生效 + 持久化）---- */
  const [settings, setSettings] = useState<EditorSettings>(() => loadSettings());
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  /* ---- 搜索高亮色与编辑器同源：经 CSS 变量供 CodeMirror 之外的区域使用（文件夹树搜索） ---- */
  useEffect(() => {
    const palette = resolveCodeTheme(isDarkMode ? settings.codeThemeDark : settings.codeThemeLight, isDarkMode).palette;
    const root = document.documentElement;
    root.style.setProperty('--heid-search-match-bg', palette.searchMatchBg);
    root.style.setProperty('--heid-search-match-outline', palette.searchMatchOutline);
  }, [isDarkMode, settings.codeThemeDark, settings.codeThemeLight]);

  /* ---- 界面语言：settings.language 解析为具体语言；rt/setRuntimeLang 供模块级文案使用 ---- */
  const lang: Lang = settings.language === 'system'
    ? resolveSystemLang(typeof navigator !== 'undefined' ? navigator.language : undefined)
    : settings.language;
  const t = useCallback((key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  useEffect(() => { setRuntimeLang(lang); }, [lang]);

  /* ---- 状态装配：diff 时间线 → 编辑器核心（标签页+撤销历史）→ 丢弃确认 → 外部监听 → 文件操作 → 会话 ---- */
  const diff = useDiffTimelines();
  const editor = useEditorState({
    maxDiffEntries: diff.maxDiffEntries,
    onInternalEdit: diff.recordInternalEdit,
    initialTabs: [makeWelcomeTab(INITIAL_WELCOME_ID)],
  });
  const { pendingDiscard, pendingDiscardRef, askDiscardConfirm } = useDiscardConfirm();
  /* 安卓另存为/首次保存的文件名确认（EMUI 系统保存框强补 .txt，先问真名再进系统框） */
  const { pendingSaveName, askSaveName } = useSaveNamePrompt();
  /* 保存并退出进行中，忽略期间的重复关闭请求 */
  const exitingRef = useRef(false);

  /* 检测到真实外部修改：追加时间线条目（按用户设置的保留条数裁剪），并按标签页脏状态分流处理 */
  const handleExternalChange = useCallback((path: string, before: string, after: string) => {
    diff.appendExternalEntry(path, before, after, Date.now());
    // 先为干净标签页以 major 方式记撤销历史（Ctrl+Z 可回退这次外部替换），再统一更新状态
    for (const t of editor.tabsRef.current) {
      if (t.path === path && !t.isDirty) editor.recordContentChange(t.id, t.content, after, true, 'external');
    }
    editor.setTabs(prev => prev.map(t => {
      if (t.path !== path) return t;
      if (!t.isDirty) {
        // 干净：内容与 originalContent 同步为新磁盘内容，不产生脏状态
        return { ...t, content: after, originalContent: after, isDirty: false };
      }
      // 脏：编辑器内容不动，originalContent 跟踪磁盘最后已知状态，保留冲突标记
      return { ...t, originalContent: after, isDirty: t.content !== after || t.eol !== t.originalEol };
    }));
  }, [diff.appendExternalEntry, editor.recordContentChange, editor.setTabs, editor.tabsRef]);

  /* 远程保存撞上「桌面期间也改过」：走与桌面外部修改完全同一套时间线语义
     （before = 我们读到的那份基线，after = 桌面当前那份），不另造一个冲突弹窗——
     这套 UI 用户在桌面上已经认识了 */
  const handleRemoteConflict = useCallback((path: string, c: RemoteConflict) => {
    /* 桌面那一份太大、正文没取回来：这时时间线里会是一条「桌面版本 = 空」的假差异，
       所以宁可只说一句，也不摆一份不存在的正文让人去采纳 */
    if (c.serverTooLarge) { appAlert(t('offline.diffTooLarge')); return; }
    const after = normalizeToLf(c.serverText);
    const tab = editor.tabsRef.current.find(t => t.path === path);
    diff.appendExternalEntry(path, tab ? normalizeToLf(tab.originalContent) : after, after, Date.now());
    editor.setTabs(prev => prev.map(t => t.path === path
      ? { ...t, originalContent: after, isDirty: t.content !== after || t.eol !== t.originalEol }
      : t));
    appAlert(t('remote.conflict'));
  }, [diff.appendExternalEntry, editor.recordContentChange, editor.setTabs, editor.tabsRef, t]);

  /* 浏览器模式与安卓（fs watch 不支持且 SAF 无真实路径）不监听外部，但内部时间线照常记录 */
  const watchedPaths = useMemo(
    () => (isTauri && !IS_ANDROID_APP ? editor.referencedPaths : []),
    [editor.referencedPaths]
  );
  const { updateKnownDiskContent } = useExternalFileWatcher({
    paths: watchedPaths,
    enabled: isTauri && !IS_ANDROID_APP,
    onExternalChange: handleExternalChange,
  });

  /* 打开着的远程文件被桌面改了（阶段 4）：与上面那条桌面外部修改**共用同一个入口**，
     所以手机上看到的是同一条时间线、同一套采纳/忽略动作，不另造一种提示。
     这里只多做一件事：把刚读到的哈希写回标签的基线 —— 不写的话，
     用户接着改完再保存，会撞上一次本不该有的「桌面期间也改过」。 */
  const remoteWatched = useMemo(
    () =>
      editor.tabs
        .filter(t => isRemotePath(t.path))
        .map(t => ({
          path: t.path as string,
          originalContent: t.originalContent,
          baseHash: t.remoteBaseHash ?? '',
        })),
    [editor.tabs],
  );
  useRemoteFileChanges({
    tabs: remoteWatched,
    onExternalChange: (path, before, after, hash) => {
      handleExternalChange(path, before, after);
      editor.setTabs(prev => prev.map(t => (t.path === path ? { ...t, remoteBaseHash: hash } : t)));
    },
  });

  /* ---- 离线写队列（阶段 5）：断连时保存不丢，重连后按排队顺序回写桌面 ----
     队列的状态只存在 useOfflineSync 里一份；树上的标记、横幅的计数都从它读。
     回放撞出的冲突走 handleRemoteConflict 那**同一个**入口 —— 手机上看到的还是同一条
     diff 时间线、同一套采纳/忽略，不因为「这次是自动回放撞上的」另造一种提示。 */
  const offline = useOfflineSync({
    onSynced: (path, textLf, baseHash) => {
      editor.setTabs(prev => prev.map(tb => (tb.path === path ? {
        ...tb,
        remoteBaseHash: baseHash,
        originalContent: tb.originalContent === textLf ? tb.originalContent : textLf,
        /* 磁盘此刻就是这一份：换行符目标已落盘，脏只由「还有没有更新的改动」决定。
           用户可能在回写的同时又打了几行，那几行继续算脏、继续被草稿保护。 */
        originalEol: tb.eol,
        isDirty: tb.content !== textLf,
      } : tb)));
      updateKnownDiskContent(path, textLf);
    },
    onConflict: (path, c) => {
      // 基线换成桌面当前那份：用户采纳完再存，不会又撞上同一次冲突
      editor.setTabs(prev => prev.map(tb => (tb.path === path ? { ...tb, remoteBaseHash: c.serverHash } : tb)));
      handleRemoteConflict(path, c);
    },
    hasTab: path => editor.tabsRef.current.some(tb => tb.path === path),
    t,
  });

  /* 树上的第五态（桌面已更新）来自既有时间线里那些还没采纳完的条目 —— 判据现成，不另记一份。
     只认远程路径：本地文件的外部改动历来靠脏点与时间线本身说话，这里不新给它加颜色。 */
  const treeMarkers = useMemo(() => {
    const m = new Map<string, TreeSyncMark>(offline.markers);
    for (const p of Object.keys(diff.diffTimelines)) {
      if (!m.has(p) && isRemotePath(p)) m.set(p, 'updated');
    }
    return m;
  }, [offline.markers, diff.diffTimelines]);

  /* 互联入口与抽屉里的离线队列摘要：数还是 useOfflineSync 那一份，这里只是换个地方说。
     桌面是服务端、没有队列，所以只有手机端才有这一项 */
  const linkOffline: LinkOfflineInfo | undefined = IS_ANDROID_APP && isTauri ? {
    offline: offline.offline,
    pending: offline.pending,
    conflicts: offline.conflicts,
    progress: offline.progress,
    onSync: () => offline.syncNow(),
    onCancel: () => offline.cancel(),
  } : undefined;

  /** 长按菜单与横幅上的「查看差异」：把那个标签切到前台再开时间线（没开着就没有差异可看） */
  const showDiffForPath = useCallback((path: string) => {
    if (!(diff.diffTimelines[path]?.length)) {
      /* 冲突是在标签没开着那一刻撞上的（比如重启后还没打开）：时间线里没有这一份，
         开一个空弹窗只会让人以为坏了。说的是下一步能做什么，不是「没有差异」 */
      appAlert(t('offline.noDiffYet'));
      return;
    }
    const tb = editor.tabsRef.current.find(x => x.path === path);
    if (tb) editor.setActiveTabId(tb.id);
    setDiffModalOpen(true);
  }, [diff.diffTimelines, editor.setActiveTabId, editor.tabsRef, t]);

  const file = useFileActions({
    editor,
    askDiscardConfirm,
    pendingDiscardRef,
    exitingRef,
    updateKnownDiskContent,
    onRemoteConflict: handleRemoteConflict,
    onRemoteOffline: offline.enqueueOffline,
    onRemoteSaved: offline.dropForPath,
    askSaveName,
    autosaveEnabled: settings.autosaveEnabled,
    autosaveIntervalSec: settings.autosaveIntervalSec,
    t,
  });

  /* ---- 多窗口（浏览器式标签拖拽，仅桌面）：本窗口身份与启动载荷 ---- */
  const [windowLabel] = useState(() => currentWindowLabel());
  const isMain = windowLabel === 'main';
  const canMultiWindow = isTauri && !IS_ANDROID_APP;
  const bootstrap = useWindowBootstrap();
  /* 启动快照：主窗口同步读本地；拖出/恢复的子窗口来自 Rust 暂存载荷 */
  const startupSession = useMemo(() => {
    if (!isTauri) return null;
    if (!isMain) return bootstrap.payload && isSessionPayload(bootstrap.payload) ? bootstrap.payload.state : null;
    return loadSessionForLabel(safeLocalStorage(), 'main');
  }, [isMain, bootstrap.payload]);
  const { writeSessionSnapshot, hydrated, hadSession } = useSessionPersistence({
    windowLabel,
    startupSession,
    startupReady: !isTauri || isMain || bootstrap.ready,
    tabsRef: editor.tabsRef,
    activeTabIdRef: editor.activeTabIdRef,
    setTabs: editor.setTabs,
    setActiveTabId: editor.setActiveTabId,
    t,
  });
  /* 会话恢复期间不画 welcome.ts 占位编辑器：主区域显示「恢复中」，完成后直接落到上次激活的文档 */
  const restoringSession = !hydrated && hadSession;

  /* 窗口按需显示（Tauri）：主/子窗口均以 visible:false 创建，等会话恢复完成
     （恢复后的标签已在本帧内容里）再显示，消除「白屏→空界面闪帧→落到上次文档」
     的三段式启动。仅主窗口 setFocus（子窗口依次显示时不应互相抢焦点）；
     Rust 侧有看门狗兜底：前端异常未显示时数秒后强制拉起 */
  const windowShowReadyRef = useRef(false);
  useEffect(() => {
    if (!isTauri || !hydrated || windowShowReadyRef.current) return;
    windowShowReadyRef.current = true;
    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        await win.show();
        if (isMain) await win.setFocus();
      } catch { /* 窗口已不存在（StrictMode 卸载等） */ }
    })();
  }, [hydrated, isMain]);

  /* 栏内实时重排（dropIndex 为含被拖标签坐标的插入点，位置无变化时跳过提交） */
  const handleMoveTab = useCallback((tabId: string, dropIndex: number) => {
    const list = editor.tabsRef.current;
    const next = applyMove(list, list.findIndex(t => t.id === tabId), dropIndex);
    if (next) editor.setTabs(next);
  }, [editor.setTabs, editor.tabsRef]);

  /* 收下其他窗口拖来的标签（合并放下 / 拖出窗口的启动载荷）：
     同路径已有标签时只聚焦不重复；先 ack 再落位，源窗口凭 ack 决定是否移除源标签 */
  const handleAdoptTransfer = useCallback((payload: TabTransferPayload, insertIndex: number) => {
    const ack = (ok: boolean) => void sendToWindow(payload.from, EV_TAB_ADOPTED, {
      transferId: payload.transferId, dragId: payload.dragId, ok,
    });
    const tab = deserializeTab(payload.tab, true);
    if (!tab) { ack(false); return; }
    if (tab.path) {
      const existing = editor.tabsRef.current.find(t => t.path === tab.path && !t.largePreview);
      if (existing) {
        if (!existing.isDirty && !existing.readOnly) {
          /* 目标是干净标签：让位给拖来的缓冲（真·移动，未保存内容随标签走） */
          editor.setTabs(prev => prev.map(t => t.id === existing.id ? { ...tab, id: existing.id } : t));
        }
        /* 目标自己也是脏标签：聚焦已有标签（源缓冲仍受草稿保护，不做静默覆盖） */
        editor.setActiveTabId(existing.id);
        ack(true);
        return;
      }
    }
    editor.setTabs(prev => {
      const arr = prev.filter(t => !(t.id === INITIAL_WELCOME_ID && !t.isDirty));
      const i = Math.max(0, Math.min(insertIndex, arr.length));
      arr.splice(i, 0, tab);
      return arr;
    });
    editor.setActiveTabId(tab.id);
    ack(true);
  }, [editor.setActiveTabId, editor.tabsRef, editor.setTabs]);

  /* 「移到新窗口」链路：新建窗口装载标签,等 ack（5s 超时兜底）成功后才移除源标签;
     栏内/跨窗的原生拖拽走 handleNativeDragStart/End(载荷经 Rust 暂存区) */
  const pendingTransfersRef = useRef(new Map<string, { tabId: string; wasOnlyTab: boolean; timer: number }>());
  const nativeTransferIdRef = useRef<string | null>(null);
  const startTransfer = useCallback(async (tabId: string, dragId: string) => {
    const tab = editor.tabsRef.current.find(t => t.id === tabId);
    if (!tab) return;
    const transferId = makeTransferId();
    const entry = { tabId, wasOnlyTab: editor.tabsRef.current.length === 1, timer: 0 };
    entry.timer = window.setTimeout(() => {
      pendingTransfersRef.current.delete(transferId);
      appAlert(t('tabs.transferFailed'));
    }, 5000);
    pendingTransfersRef.current.set(transferId, entry);
    const payload: TabTransferPayload = { kind: 'tab', from: windowLabel, transferId, dragId, wasOnlyTab: entry.wasOnlyTab, tab: serializeTab(tab) };
    const sent = (await createDocumentWindow(windowLabel, payload)) !== null;
    if (!sent) {
      window.clearTimeout(entry.timer);
      pendingTransfersRef.current.delete(transferId);
      appAlert(t('tabs.transferFailed'));
    }
  }, [editor.tabsRef, t, windowLabel]);

  /* 原生拖拽开始:登记载荷(目标窗口 drop 时消费),同时登记 ack 匹配项 */
  const handleNativeDragStart = useCallback((tabId: string) => {
    const tab = editor.tabsRef.current.find(t => t.id === tabId);
    if (!tab) return;
    const transferId = makeTransferId();
    nativeTransferIdRef.current = transferId;
    pendingTransfersRef.current.set(transferId, {
      tabId, wasOnlyTab: editor.tabsRef.current.length === 1, timer: 0,
    });
    void beginTabDrag({
      kind: 'tab', from: windowLabel, transferId, dragId: makeDragId(),
      wasOnlyTab: editor.tabsRef.current.length === 1, tab: serializeTab(tab),
    });
  }, [editor.tabsRef, windowLabel]);

  /* 原生拖拽结束:落在本窗口标签条 = 重排完成(撤销暂存);
     落在别处 = 交由 Rust 收尾——其它窗口已收下(ack 处理)或脱离成窗到光标位置 */
  const handleNativeDragEnd = useCallback((tabId: string, handled: boolean, grab: { grabDx: number; grabDy: number }) => {
    const transferId = nativeTransferIdRef.current;
    nativeTransferIdRef.current = null;
    if (handled) {
      if (transferId) pendingTransfersRef.current.delete(transferId);
      void cancelTabDrag();
      return;
    }
    void (async () => {
      const action = await finishTabDrag(grab);
      if (action === 'consumed') return; /* ack 监听器负责移除源标签 */
      if (!action) {
        if (transferId) pendingTransfersRef.current.delete(transferId);
        appAlert(t('tabs.transferFailed'));
        return;
      }
      /* detached:新窗口装载后回 ack;5s 未回执提示失败、重新显示源窗口、标签保留 */
      const entry = transferId ? pendingTransfersRef.current.get(transferId) : undefined;
      if (entry) {
        entry.timer = window.setTimeout(() => {
          if (transferId) pendingTransfersRef.current.delete(transferId);
          void (async () => {
            try {
              const { getCurrentWindow } = await import('@tauri-apps/api/window');
              const win = getCurrentWindow();
              await win.show();
              await win.setFocus();
            } catch { /* 窗口已不存在 */ }
          })();
          appAlert(t('tabs.transferFailed'));
        }, 5000);
      }
    })();
  }, [t]);

  /* 拖拽异常中止(dragend 早到,按钮未松):清掉暂存载荷与回执登记,
     不重排、不脱离——标签留在原窗口 */
  const handleNativeDragCancel = useCallback((_tabId: string) => {
    const transferId = nativeTransferIdRef.current;
    nativeTransferIdRef.current = null;
    if (transferId) pendingTransfersRef.current.delete(transferId);
    void cancelTabDrag();
  }, []);

  /* 其它窗口把标签放到本窗口标签条:消费暂存载荷并收下(ack 回执给源窗口) */
  const handleAdoptForeignDrop = useCallback((insertIndex: number) => {
    void (async () => {
      const payload = await consumePendingDrag();
      if (payload) handleAdoptTransfer(payload, insertIndex);
    })();
  }, [handleAdoptTransfer]);

  /* ack 回执：唯一标签已随新窗口落位 → 注销会话后自毁；否则移除源标签 */
  useEffect(() => {
    if (!canMultiWindow) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    (async () => {
      const fn = await listenTabEvent<{ transferId?: string; ok?: boolean }>(EV_TAB_ADOPTED, (p) => {
        if (!p || typeof p.transferId !== 'string') return;
        const entry = pendingTransfersRef.current.get(p.transferId);
        if (!entry) return;
        window.clearTimeout(entry.timer);
        pendingTransfersRef.current.delete(p.transferId);
        if (!p.ok) {
          /* 采纳失败:源窗口若已因脱离隐藏,重新显示(标签仍在) */
          void (async () => {
            try {
              const { getCurrentWindow } = await import('@tauri-apps/api/window');
              await getCurrentWindow().show();
            } catch { /* 窗口已不存在 */ }
          })();
          return;
        }
        if (entry.wasOnlyTab) {
          /* 内容已迁移，窗口已无未保存状态：清会话登记后自毁（destroy 不走关闭确认） */
          releaseWindowSession(safeLocalStorage(), windowLabel, false);
          void (async () => {
            try {
              const { getCurrentWindow } = await import('@tauri-apps/api/window');
              await getCurrentWindow().destroy();
            } catch (e) { console.error('空窗口自毁失败:', e); }
          })();
          return;
        }
        editor.deleteTab(entry.tabId);
      });
      if (disposed) fn();
      else unlisten = fn;
    })();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [canMultiWindow, editor.deleteTab, windowLabel]);

  /* 拖出的子窗口装载启动载荷：整窗追加（新窗口初始只有 welcome 占位） */
  useEffect(() => {
    if (!isTauri || isMain) return;
    const p = bootstrap.payload;
    if (!p || !isTabTransferPayload(p)) return;
    handleAdoptTransfer(p, editor.tabsRef.current.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap.payload, handleAdoptTransfer, isMain]);

  /* 任务栏标题跟随激活文档（浏览器式；多窗口下各窗口可分辨） */
  const activeTabTitle = editor.activeTab?.title;
  useEffect(() => {
    if (!isTauri || IS_ANDROID_APP) return;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      getCurrentWindow().setTitle(activeTabTitle ? `${activeTabTitle} - H.I.D.E` : 'H.I.D.E').catch(() => {});
    });
  }, [activeTabTitle]);

  /* 快照跟随标签页变化 */
  useEffect(() => {
    writeSessionSnapshot();
  }, [editor.tabs, editor.activeTab, writeSessionSnapshot]);

  /* ---- 撤销外部修改：把该条 before 写回磁盘（按该文件标签页的编码/换行符），编辑器同步回退 ---- */
  const diffTimelinesRef = useRef(diff.diffTimelines);
  diffTimelinesRef.current = diff.diffTimelines;
  const internalDiffTimelinesRef = useRef(diff.internalDiffTimelines);
  internalDiffTimelinesRef.current = diff.internalDiffTimelines;

  const handleRevertDiff = useCallback(async (path: string, entryId: string) => {
    const entry = (diffTimelinesRef.current[path] ?? []).find(e => e.id === entryId);
    if (!entry) return;
    const refTab = editor.tabsRef.current.find(t => t.path === path);
    const encoding = refTab?.encoding ?? 'utf-8';
    const bom = refTab?.bom ?? false;
    const eol = refTab?.eol ?? 'lf';
    try {
      await writeLocalPath(path, applyLineEnding(entry.before, eol), encoding, bom);
    } catch (e) {
      console.error('撤销外部修改失败（写回磁盘）:', path, e);
      return;
    }
    updateKnownDiskContent(path, entry.before);
    diff.dropExternalFrom(path, entryId);
    // 该路径所有标签页的 originalContent 同步为写回内容（它始终跟踪磁盘最后已知状态）
    for (const t of editor.tabsRef.current) {
      if (t.path === path && !t.isDirty) editor.recordContentChange(t.id, t.content, entry.before, true, 'revert');
    }
    editor.setTabs(prev => prev.map(t => {
      if (t.path !== path) return t;
      if (!t.isDirty) {
        // 干净：编辑器内容同步回退并计入撤销历史
        return { ...t, content: entry.before, originalContent: entry.before, isDirty: false };
      }
      // 脏：本地内容不动，isDirty 依据新的 originalContent 重新成立
      return { ...t, originalContent: entry.before, isDirty: t.content !== entry.before || t.eol !== t.originalEol };
    }));
  }, [diff, editor.recordContentChange, editor.setTabs, editor.tabsRef, updateKnownDiskContent]);

  /* 撤销（内部）：把编辑器内容恢复到该条 before（磁盘不动），该条及其后所有条目移除。
     回退本身以 major 记入撤销历史（Ctrl+Z 可恢复），source=revert 不再进时间线 */
  const handleRevertInternalDiff = useCallback((path: string, entryId: string) => {
    const entry = (internalDiffTimelinesRef.current[path] ?? []).find(e => e.id === entryId);
    if (!entry) return;
    diff.dropInternalFrom(path, entryId);
    for (const t of editor.tabsRef.current) {
      if (t.path === path) editor.recordContentChange(t.id, t.content, entry.before, true, 'revert');
    }
    editor.setTabs(prev => prev.map(t => {
      if (t.path !== path) return t;
      return { ...t, content: entry.before, isDirty: entry.before !== t.originalContent || t.eol !== t.originalEol };
    }));
  }, [diff, editor.recordContentChange, editor.setTabs, editor.tabsRef]);

  /* 路径不再被任何标签页引用：丢弃其两条时间线（外部监听由 hook 自行拆除清理） */
  useEffect(() => {
    const live = new Set(editor.referencedPaths);
    const dropStale = <T,>(prev: Record<string, T[]>): Record<string, T[]> => {
      const stale = Object.keys(prev).filter(p => !live.has(p));
      if (stale.length === 0) return prev;
      const next = { ...prev };
      stale.forEach(p => delete next[p]);
      return next;
    };
    diff.setDiffTimelines(dropStale);
    diff.setInternalDiffTimelines(dropStale);
  }, [editor.referencedPaths, diff.setDiffTimelines, diff.setInternalDiffTimelines]);

  /* 提醒与当前标签页联动：只统计激活文件自己的未处理条数（每标签独立，切换标签页即切换提醒） */
  const activePendingDiffs = editor.activeTab?.path ? (diff.diffTimelines[editor.activeTab.path]?.length ?? 0) : 0;

  /* 脏且存在未处理外部 diff 的标签（TabBar 橙点提示） */
  const conflictedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const t of editor.tabs) {
      if (t.isDirty && t.path && (diff.diffTimelines[t.path]?.length ?? 0) > 0) ids.add(t.id);
    }
    return ids;
  }, [editor.tabs, diff.diffTimelines]);

  /* ---- 查找 / 替换 / 跳转到行（编辑器内浮层 + 预览查找，弹出在指针位置）---- */
  const [findState, setFindState] = useState({ open: false, showReplace: false, goto: false });
  const openFind = useCallback((showReplace = false, goto = false) => {
    /* 查找栏挂在 CodeEditor 上；大文件分块预览标签无编辑器，窗口流式查找未在范围 */
    if (editor.activeTab?.largePreview) return;
    setFindState({ open: true, showReplace, goto });
  }, [editor.activeTab]);
  const closeFind = useCallback(() => {
    setFindState(s => ({ ...s, open: false }));
  }, []);
  const getPointer = useLastPointer();

  /* ---- 弹层与 UI 状态 ---- */
  const [menuOpen, setMenuOpen] = useState(false);
  /* 应用内警示弹窗（毛玻璃，替代原生 alert）：lib 层经 appAlert() 全局入口触发 */
  const [alertState, setAlertState] = useState<{ message: string; resolve: () => void } | null>(null);
  const showAlert = useCallback((message: string) => {
    return new Promise<void>(resolve => {
      setAlertState(prev => { prev?.resolve(); return { message, resolve }; });
    });
  }, []);
  const closeAlert = useCallback(() => {
    setAlertState(s => { s?.resolve(); return null; });
  }, []);
  useEffect(() => {
    registerAppAlert(showAlert);
    return () => registerAppAlert(null);
  }, [showAlert]);
  /* 标签栏右键菜单（tabId 为 null 表示右键在标签条空白处，无「关闭其他」锚点） */
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tabId: string | null } | null>(null);
  /* 通用图片查看器（文件树点击图片文件打开，复用预览内的查看器组件） */
  const [imageViewer, setImageViewer] = useState<{ src: string; name: string } | null>(null);
  const openImageInViewer = useCallback(async (path: string) => {
    try {
      const src = await resolveImageSrc(path);
      setImageViewer({ src, name: displayNameFromPath(path) });
    } catch (e) {
      appAlert(e instanceof ImageForbiddenError ? t('image.errForbidden') : t('image.errLoad'));
    }
  }, [t]);

  /* 主菜单「最近打开」二级子菜单开合（菜单整体关闭时一并复位）。
     关闭走短延迟：鼠标从触发项移向子菜单（经过桥接区）时不中断 */
  const [recentSubOpen, setRecentSubOpen] = useState(false);
  const recentSubTimerRef = useRef<number | null>(null);
  const recentTriggerRef = useRef<HTMLButtonElement | null>(null);
  const recentSubRef = useRef<HTMLDivElement | null>(null);
  const [recentSubPos, setRecentSubPos] = useState<{ left: number; top: number } | null>(null);
  const openRecentSub = useCallback(() => {
    if (recentSubTimerRef.current !== null) {
      clearTimeout(recentSubTimerRef.current);
      recentSubTimerRef.current = null;
    }
    setRecentSubOpen(true);
    /* portal 到 body 后需自行定位：贴触发项右侧展开（触发项距主菜单右缘内缩 6px，
       偏移取 14px 即子菜单与主菜单面板之间留约 8px 间隙），越界收进视口 */
    const el = recentTriggerRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      setRecentSubPos({
        left: Math.max(4, Math.min(r.right + 10, window.innerWidth - 268)),
        top: Math.max(4, Math.min(r.top - 4, window.innerHeight - 360)),
      });
    }
  }, []);
  const scheduleCloseRecentSub = useCallback(() => {
    if (recentSubTimerRef.current !== null) clearTimeout(recentSubTimerRef.current);
    recentSubTimerRef.current = window.setTimeout(() => {
      recentSubTimerRef.current = null;
      setRecentSubOpen(false);
    }, 180);
  }, []);
  const cancelRecentSubTimer = useCallback(() => {
    if (recentSubTimerRef.current !== null) {
      clearTimeout(recentSubTimerRef.current);
      recentSubTimerRef.current = null;
    }
  }, []);
  useEffect(() => cancelRecentSubTimer, [cancelRecentSubTimer]);
  const [aboutOpen, setAboutOpen] = useState(false);
  /* 「关于」里复制下载链接的回执，2 秒后自动收回 */
  const [downloadLinkCopied, setDownloadLinkCopied] = useState(false);
  useEffect(() => {
    if (!downloadLinkCopied) return;
    const timer = setTimeout(() => setDownloadLinkCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [downloadLinkCopied]);
  /* 移动端：标签页抽屉开合 */
  const [tabSheetOpen, setTabSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /* 手机顶栏那颗「扫一扫」点开的相机层（桌面/平板那颗按钮自己管自己的浮层） */
  const [scanOpen, setScanOpen] = useState(false);
  /* 「电脑上正打开的文件」那一屏：全 App 只挂一份，扫码连上后的落地页与设置里那颗钮都开它。
     开合的两个回调就摆在这，`usePlatformIntegration` 的返回键链要按名字引它们 */
  const [remoteTabsOpen, setRemoteTabsOpen] = useState(false);
  const showRemoteTabs = useCallback(() => setRemoteTabsOpen(true), []);
  const closeRemoteTabs = useCallback(() => setRemoteTabsOpen(false), []);
  /* 手机端「设备互联」那一屏与「互联日志」那一屏：各只挂一份，
     手机的整屏入口、桌面浮层里那几颗钮开的都是一份。
     「已连接」那副样子的顶栏按钮点进来的是前者（以前是设置里那一格，2026-09-28 剥离成整屏） */
  const [deviceLinkOpen, setDeviceLinkOpen] = useState(false);
  const showDeviceLink = useCallback(() => setDeviceLinkOpen(true), []);
  const closeDeviceLink = useCallback(() => setDeviceLinkOpen(false), []);
  /* 「互联日志」不是一层浮层，是一张只读文本标签页（与更新文档同一类瞬态标签）：
     这是个文本编辑器，日志就该按文本的样子看 —— 能搜、能折行、能滚回去看那条失败，
     内容随环实时追加，200 条封顶由环自己管，要拿走就走「另存为」 */
  const openLinkLog = useCallback(() => {
    editor.setTabs(prev => (
      prev.some(tb => tb.id === LINK_LOG_TAB_ID)
        ? prev
        : [...prev, makeLinkLogTab(t('link.logTabTitle'), renderLogText(t))]
    ));
    editor.setActiveTabId(LINK_LOG_TAB_ID);
    /* 手机那一屏收掉：日志在编辑器里，盖着它等于让人先关一层才看见 */
    setDeviceLinkOpen(false);
  }, [editor.setTabs, editor.setActiveTabId, t]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [urlImportOpen, setUrlImportOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
  const [templateManagerFrom, setTemplateManagerFrom] = useState<'picker' | 'settings'>('picker');
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);
  const [treeRootPath, setTreeRootPath] = useState<string | null>(() => loadTreeRoot());
  useEffect(() => {
    /* 远程根不落盘：重启后那条连接多半已经没了，存下来只会换来开机一棵读不出内容的树。
       这里既不写也不清，之前记的本地根下次启动照旧恢复 */
    if (treeRootPath?.startsWith('hide-remote://')) return;
    saveTreeRoot(treeRootPath);
  }, [treeRootPath]);

  /* ---- 文件树管理操作的标签页同步与危险确认（管理命令在 FileTreeSidebar 内执行） ---- */

  /** 删除确认（复用全局自绘确认弹窗，标题换为删除语义） */
  const askTreeConfirm = useCallback((message: string, confirmText: string) => {
    return askDiscardConfirm(message, confirmText, undefined, t('tree.deleteTitle')).then(d => d === 'discard');
  }, [askDiscardConfirm, t]);

  /** 树内重命名/移动后同步受影响标签页：文件自身换路径，目录则替换其子树前缀 */
  const handleTreeTabsRenamed = useCallback((oldPath: string, newPath: string, isDir: boolean) => {
    const prefix = oldPath.endsWith('/') || oldPath.endsWith('\\') ? oldPath : oldPath + '/';
    editor.setTabs(prev => prev.map(tab => {
      const retab = (np: string) => ({
        ...tab, path: np, title: displayNameFromPath(np), language: detectLanguageFromPath(np),
      });
      if (tab.path === oldPath) return retab(newPath);
      if (isDir && tab.path && tab.path.startsWith(prefix)) return retab(newPath + tab.path.slice(oldPath.length));
      return tab;
    }));
  }, [editor.setTabs]);

  /** 树内删除后同步标签页：干净标签直接关闭；脏标签摘除路径保留缓冲（保存时走另存为） */
  const handleTreeFileDeleted = useCallback((path: string) => {
    editor.setTabs(prev => prev.flatMap(tab => {
      if (tab.path !== path) return [tab];
      return tab.isDirty && !tab.readOnly ? [{ ...tab, path: null }] : [];
    }));
  }, [editor.setTabs]);

  /* 主菜单的「自己人」= 「菜单」那颗按钮 + 它摊开的面板，不是整条菜单栏。
     算成整条栏的话，点栏上别的按钮收不掉菜单 —— 菜单栏上自己也有一颗带浮层的
     （设备互联），两层于是同时摊在左上角，DOM 里靠后的把靠前的压住，
     浮层的标题被菜单挡掉半张（2026-09-28 平板实测）。 */
  const menuRef = useRef<HTMLButtonElement | null>(null);
  const menuPanelRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<MarkdownPreviewHandle | null>(null);

  /* 关于弹窗：Esc 关闭 */
  useEffect(() => {
    if (!aboutOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAboutOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [aboutOpen]);

  /* 菜单：点击外部或 Esc 关闭 */
  useEffect(() => {
    if (!menuOpen) {
      cancelRecentSubTimer();
      setRecentSubOpen(false);
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      if (menuPanelRef.current?.contains(e.target as Node)) return;
      if (recentSubRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, cancelRecentSubTimer]);

  /* 标签右键菜单：点击外部或 Esc 关闭 */
  const tabMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!tabMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!tabMenuRef.current?.contains(e.target as Node)) setTabMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [tabMenu]);

  /* ---- 全局快捷键 ---- */
  const hasTabRef = useRef(!!editor.activeTab);
  hasTabRef.current = !!editor.activeTab;
  useAppShortcuts({
    save: file.handleSave,
    saveAs: file.handleSaveAs,
    print: !IS_ANDROID_APP ? () => void handlePrint() : undefined,
    openFile: file.handleOpenFile,
    newFile: file.handleNewFile,
    undo: editor.handleUndo,
    redo: editor.handleRedo,
    openFind,
    closeActiveTab: () => {
      if (editor.activeTabIdRef.current) void file.closeTab(editor.activeTabIdRef.current);
    },
    switchTab: (delta) => {
      const list = editor.tabsRef.current;
      if (list.length < 2) return;
      const idx = list.findIndex(t => t.id === editor.activeTabIdRef.current);
      editor.setActiveTabIdRef.current(list[(idx + delta + list.length) % list.length].id);
    },
    hasTab: () => hasTabRef.current,
  });

  /* ---- 退出确认：有未保存标签时弹应用内确认弹窗，返回是否允许关闭 ----
     多窗口：确认销毁前处置本窗口会话——最后一个窗口（= 退出应用）保留全部快照
     供下次整体还原；否则清自己的快照并从清单注销（窗口没了，标签不应复活） */
  const confirmWindowClose = useCallback(async (): Promise<boolean> => {
    if (exitingRef.current) return false;
    const dirtyCount = editor.tabsRef.current.filter(t => t.isDirty).length;
    if (dirtyCount === 0) {
      if (canMultiWindow) releaseWindowSession(safeLocalStorage(), windowLabel, (await windowCount()) <= 1);
      return true;
    }
    const decision = await askDiscardConfirm(
      t('confirm.exitDirtyTitle', { n: dirtyCount }),
      t('confirm.exitNoSave'),
      t('confirm.exitAndSave'),
    );
    if (decision === 'cancel') return false;
    if (decision === 'discard') {
      /* 用户明确放弃：清除脏标签草稿并刷新快照，标签不应在崩溃恢复中"复活" */
      for (const tb of editor.tabsRef.current) {
        if (tb.isDirty) deleteDraftFor(tb);
      }
      writeSessionSnapshot();
      if (canMultiWindow) releaseWindowSession(safeLocalStorage(), windowLabel, (await windowCount()) <= 1);
      return true;
    }
    /* 退出并保存：逐个落盘（有路径静默写盘，无路径走另存为对话框），
       任一保存被取消/失败则中止退出留在应用，避免静默丢数据 */
    exitingRef.current = true;
    try {
      const dirty = editor.tabsRef.current.filter(t => t.isDirty && !t.readOnly);
      for (const tab of dirty) {
        const ok = await file.persistTab(tab, !tab.path);
        if (!ok) return false;
      }
      writeSessionSnapshot();
      if (canMultiWindow) releaseWindowSession(safeLocalStorage(), windowLabel, (await windowCount()) <= 1);
      return true;
    } finally {
      exitingRef.current = false;
    }
  }, [askDiscardConfirm, canMultiWindow, file.persistTab, windowLabel, writeSessionSnapshot, editor.tabsRef, t]);
  const confirmWindowCloseRef = useRef(confirmWindowClose);
  confirmWindowCloseRef.current = confirmWindowClose;

  /* ---- 更新文档（只读标签页）：更新重启后自动打开一次（最新一份）；
     「关于 → 更新文档」随时重看，折叠列表可回看过往版本 ---- */
  const [releaseNotesList, setReleaseNotesList] = useState<StoredReleaseNotes[]>(() => loadReleaseNotesList());
  const [pastNotesOpen, setPastNotesOpen] = useState(false);
  const latestNotes = releaseNotesList[0] ?? null;
  const pastNotes = releaseNotesList.slice(1);

  /** 打开（或替换内容并聚焦）固定 id 的更新文档标签页：预览视图、只读、不落盘 */
  const openReleaseNotesTab = useCallback((entry: StoredReleaseNotes) => {
    const markdown = entry.notes.trim().length > 0 ? entry.notes : t('update.notesEmpty');
    editor.setTabs(prev => {
      const fresh = makeReleaseNotesTab(`${t('update.releaseNotes')} v${entry.version}.md`, markdown);
      const index = prev.findIndex(tab => tab.id === RELEASE_NOTES_TAB_ID);
      if (index < 0) return [...prev, fresh];
      const copy = prev.slice();
      copy[index] = fresh;
      return copy;
    });
    editor.setActiveTabId(RELEASE_NOTES_TAB_ID);
  }, [editor.setTabs, editor.setActiveTabId, t]);

  /* ---- 平台适配（拖拽 / 外部交来的文件 / 链接守卫 / 关闭拦截 / 安卓返回键与安全区 / 浏览器兜底）---- */
  /* 编辑器/预览的 Markdown 格式菜单与选区操作条：开不开跟选区住在组件内部，经 fmtMenuBus
     上报——返回键逐层关闭链要看得见它们，否则菜单开着按返回会直接走到退出确认 */
  const [fmtMenuOpen, setFmtMenuOpen] = useState(false);
  const [selBarOpen, setSelBarOpen] = useState(false);
  useEffect(() => subscribeFmtMenuOpen(setFmtMenuOpen), []);
  useEffect(() => subscribeSelBarOpen(setSelBarOpen), []);
  const overlayState = {
    tabSheetOpen, menuOpen, aboutOpen, pendingDiscard, saveNameOpen: !!pendingSaveName, findOpen: findState.open, settingsOpen, scanOpen,
    remoteTabsOpen, deviceLinkOpen, shortcutsOpen, tabMenuOpen: !!tabMenu, fmtMenuOpen, selBarOpen,
    /* diff 在手机上是一整页：不挂进返回键逐层关闭链的话，从它按返回会直接掉到退出确认 */
    diffOpen: diffModalOpen,
  };
  usePlatformIntegration({
    openPathIntoTab: file.openPathIntoTab,
    openPathFromExternal: file.openPathFromExternal,
    openSharedText: file.openSharedText,
    onDropFiles: (files) => void file.openDroppedFiles(files),
    hydrated,
    tabsRef: editor.tabsRef,
    confirmWindowCloseRef,
    overlayState,
    overlayActions: {
      cancelDiscard: () => pendingDiscard?.resolve('cancel'),
      closeSaveName: () => pendingSaveName?.resolve(null),
      closeFmtMenu: () => closeAllFmtMenus(),
      closeSelBar: () => closeAllSelBars(),
      closeFind,
      closeSettings: () => setSettingsOpen(false),
      closeDiff: () => setDiffModalOpen(false),
      closeScan: () => setScanOpen(false),
      closeRemoteTabs,
      closeDeviceLink,
      closeShortcuts: () => setShortcutsOpen(false),
      closeTabMenu: () => setTabMenu(null),
      closeTabSheet: () => setTabSheetOpen(false),
      closeMenu: () => setMenuOpen(false),
      closeAbout: () => setAboutOpen(false),
    },
  });

  /* ---- 设备互联：上次开着就自动重新 bind（桌面，2026-09-23 定的「记忆开关」）；
     手机侧则按记住的设备免扫自动重连。两者各自只在对应端生效。
     等 hydrated 之后再跑：阶段 2 的共享范围取的是文件树当前根，早了会拿到空值。
     只由主窗口发起 —— 服务端是**进程级单例**（一个端口），每个文档窗口各跑一次
     就等于"新开一个窗口"会把手机上正连着的那条链路换掉（多窗口是阶段 3 才成真的场景）。 ---- */
  useEffect(() => {
    if (!hydrated || !isMain) return;
    void autoStartFromPrefs();
    void autoReconnectFromPrefs();
  }, [hydrated, isMain]);

  /* 手机上链路掉了（息屏被系统掐、Wi-Fi 抖）自己按退避接回来，见 `startLinkKeepAlive` */
  useEffect(() => startLinkKeepAlive(), []);

  /* 互联日志环：状态跃迁、对端推送、命令没过的那几次都记进来，
     「设备互联」里那行「互联日志」点开的就是这一份（`linkLog.ts`） */
  useEffect(() => installLinkLogging(), []);

  /* ---- 互联日志那张标签页：环里多一行就把它摊进内容 ----
     基线（originalContent）跟着一起换：这张标签永远不脏 —— 它没有「未保存的修改」这个概念，
     关掉不用问、自动保存不碰它、草稿也不给它留一份。
     依赖只取「有没有这张标签」这一个布尔：内容自己会改，把它放进依赖就成了自激循环。 */
  const logText = editor.tabs.find(tb => tb.id === LINK_LOG_TAB_ID)?.content ?? null;
  const logTabOpen = logText !== null;
  useEffect(() => {
    if (!logTabOpen) return;
    const write = () => {
      const text = renderLogText(t);
      editor.setTabs(prev => prev.map(tb => (
        tb.id === LINK_LOG_TAB_ID && tb.content !== text
          ? { ...tb, content: text, originalContent: text, isDirty: false }
          : tb
      )));
    };
    write();
    return subscribeLinkLog(write);
  }, [logTabOpen, editor.setTabs, t]);

  /* 贴住最新：只有本来就在底部附近才跟着往下滚。往上翻着找那条失败的人，
     不该被刚来的一条拽回底部 —— 日志这东西，翻回去的时候正是最需要它不动的时候。 */
  const logScroller = useRef<HTMLElement | null>(null);
  const logPinned = useRef(true);
  const bindLogScroller = useCallback((el: HTMLElement | null) => {
    if (logScroller.current === el) return;
    logScroller.current = el;
    if (!el) return;
    el.addEventListener('scroll', () => {
      logPinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    }, { passive: true });
  }, []);
  useLayoutEffect(() => {
    const el = logScroller.current;
    if (!el || !logPinned.current) return;
    el.scrollTop = el.scrollHeight;
  }, [logText]);

  /* 手机上「记住了哪台电脑」只能跟着**状态推送**记：`link_client_pair` 这类命令在握手完成前
     就返回了，那一刻的快照里 `peerKeyId` 还是空的，在返回值上记就等于永远慢一次配对 ——
     下次启动的免扫重连会拿一个桌面已经不认的 keyId 去撞（报「未配对」），而这条注定失败的旧
     连接又会和用户紧接着扫的这一次撞在一起（2026-09-27 他手机上「对端已关闭连接」就是这么来的）。
     订阅放这一处，扫码 / 粘贴 / 短码 / 免扫重连四条路都覆盖到。 */
  useEffect(() => {
    if (!IS_ANDROID_APP || !isTauri) return;
    return subscribeLinkStatus((s) => rememberPeer(s));
  }, []);

  /* ---- 连上那台电脑之后的「交接」（2026-09-27 他点名的三条）----
     桌面上正看着的那一份摊到手机前台、其余桌面标签排进标签条、桌面那棵文件夹树换掉手机这棵。
     四个「我主动要连」的入口（扫一扫 / 粘贴配对码 / 短码 / 免扫重连）都只立一个意图，
     做成哪几件事由那条状态订阅判 —— 握手还在 Rust 的连接线程里跑，命令返回那一刻没结果。
     掉线自动接回来**不走**这里：那是系统在后台补链路，不该顺手重读磁盘盖掉用户没保存的改动。 */
  const beginHandoff = useLinkHandoff({
    enabled: IS_ANDROID_APP && isTauri,
    hasTab: (p) => editor.tabs.some((t) => t.path === p),
    /* 交接带进来的那些不进「最近打开」：身份键里的 keyId 每重新配对一次就换，
       一排点了打不开的死条目留在手机上不划算（见 openPathIntoTab 的 recent 参数） */
    openRemote: async (p, activate) => { await file.openPathIntoTab(p, undefined, { activate, recent: false }); },
    /* 电脑上正看着那一份手机里已经开着（冷启动刚从会话快照恢复回来就是这形状）：
       只把它切到前台。重读磁盘会慢一次，而手机上那份要是正改着，就被盖没了 */
    reveal: (p) => { const t = editor.tabs.find((x) => x.path === p); if (t) editor.setActiveTabId(t.id); },
    /* 只换根，抽屉开合不动：扫完码第一眼要看见的是那一份文档，不是树 */
    adoptRoot: (root) => setTreeRootPath(root),
    /* 一份都接不过来（桌面没开标签，或开的都还脏着）→ 落回那一屏，
       它本来就是为「这一份为什么接管不了」写的 */
    onNothing: showRemoteTabs,
    onFailed: (msg) => appAlert(msg),
  });

  /* ---- 分屏同步滚动 ---- */
  const { attachEditorScroller, attachPreviewScroller } = useSplitScroll();
  /* JSON/YAML 分屏同步滚动：编辑器 ↔ 结构树（同一套比例映射 + 短时锁） */
  const {
    attachEditorScroller: attachJsonEditorScroller,
    attachPreviewScroller: attachJsonTreeScroller,
  } = useSplitScroll();

  /* ---- 应用更新（桌面签名安装 / 安卓版本检查提示；每次启动自动静默检查一次）---- */
  const updater = useUpdater();
  useUpdateNotifications(updater, t);
  const [appVersion, setAppVersion] = useState<string>(FALLBACK_APP_VERSION);
  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    import('@tauri-apps/api/app')
      .then(m => m.getVersion())
      .then(v => { if (!cancelled && v) setAppVersion(v); })
      .catch(() => { /* 保留兜底版本号 */ });
    return () => { cancelled = true; };
  }, []);

  /* 「忽略此版本」曾是一个没有反悔入口的静默开关：点了之后左下角再不提示，界面上也看不出
     为什么不提示，人就一直停在旧版（v1.5.3 发出去后没再发新版，正是这种静默）。只要被忽略的
     版本比当前版本新，就在「关于」里显出来，一键清掉记录并立刻重新检查。
     弹窗打开时也重读一遍——本会话内刚点过「忽略此版本」同样要看得见。 */
  const [ignoredAhead, setIgnoredAhead] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    const v = getIgnoredVersion();
    setIgnoredAhead(v && isNewerVersion(v, appVersion) ? v : null);
  }, [appVersion, aboutOpen, updater.latestVersion]);

  /* 更新重启后：打开「当前版本」的未展示文档（每个版本只自动打开一次；空说明不开，仍可在「关于」重看）。
     等会话恢复完成（hydrated）再打开，避免恢复流程抢走焦点/把标签挤到恢复标签之前。
     展示落空时自愈一次：发行说明的写入随 v1.3.0 上线，旧版直升上来的客户端列表为空——
     经 http_get 抓 latest.json，其 version 恰为当前版本时补种（有新版在先则不动作） */
  const notesSeedAttemptedRef = useRef(false);
  useEffect(() => {
    if (!isTauri || !hydrated) return;
    const pending = consumeStartupReleaseNotes(appVersion);
    setReleaseNotesList(loadReleaseNotesList());
    if (pending && pending.notes.trim().length > 0) { openReleaseNotesTab(pending); return; }
    if (notesSeedAttemptedRef.current) return;
    notesSeedAttemptedRef.current = true;
    void (async () => {
      try {
        const info = await fetchLatestJson(tauriHttpGetText, latestJsonUrlsFor(IS_ANDROID_APP));
        if (maybeSeedCurrentVersionNotes(appVersion, info)) {
          setReleaseNotesList(loadReleaseNotesList());
          const seeded = consumeStartupReleaseNotes(appVersion);
          if (seeded && seeded.notes.trim().length > 0) openReleaseNotesTab(seeded);
        }
      } catch { /* 自愈静默失败：浏览器模式无命令、离线、网络异常均不提示 */ }
    })();
  }, [appVersion, hydrated, openReleaseNotesTab]);
  /* 自动检查发现新版本时，通知编排 hook 已把文档落盘——同步「关于」入口的可用态 */
  useEffect(() => {
    if (updater.phase === 'available') setReleaseNotesList(loadReleaseNotesList());
  }, [updater.phase]);

  /* ---- 文件树侧栏：选择器走平台提供者；记忆根目录，抽屉默认关闭 ---- */
  const chooseTreeFolder = useCallback(async () => {
    const l = getDirLister(isTauri, IS_ANDROID_APP);
    if (!l) return;
    const p = await l.chooseRoot();
    if (p) { setTreeRootPath(p); setTreeOpen(true); }
  }, []);
  const handleToggleTree = useCallback(() => {
    if (treeOpen) { setTreeOpen(false); return; }
    if (!treeRootPath) { void chooseTreeFolder(); return; }
    setTreeOpen(true);
  }, [treeOpen, treeRootPath, chooseTreeFolder]);
  const handleTreeRootChange = useCallback((p: string | null) => {
    setTreeRootPath(p);
    if (!p) setTreeOpen(false);
  }, []);
  /* 手机端顶栏只留扫码与菜单两颗：标签页抽屉与文件树改由屏幕左右边缘滑入 */
  usePhoneEdgeSwipes({
    enabled: isPhone,
    /* 跟随选区的那条小工具条不算「盖住界面的浮层」：选中文字时也该能边缘滑出抽屉/文件树。
       格式菜单、抽屉这类成屏的浮层才拦（overlayState 的其余项） */
    blocked: () => Object.entries(overlayState).some(([k, v]) => !!v && k !== 'selBarOpen'),
    onLeftEdge: () => { if (!treeOpen) handleToggleTree(); },
    onRightEdge: () => setTabSheetOpen(true),
  });
  /* 手机「浏览这台电脑的文件」：远程根由已连接设备的 id 直接构成，没有"再选一次目录"
     这一步（共享范围就是桌面文件树那个根）；顺手收掉设置页，抽屉才看得见 */
  const openRemoteTree = useCallback((p: string) => {
    setTreeRootPath(p);
    setTreeOpen(true);
    setSettingsOpen(false);
  }, []);

  /* 手机在「电脑上正打开的」列表里点一行：设置页要收掉，否则手机上整页仍是设置，
     看不见刚打开的那个标签（与上面进远程文件树同一条道理） */
  const openRemoteFile = useCallback((p: string) => {
    setSettingsOpen(false);
    void file.openPathIntoTab(p);
  }, [file.openPathIntoTab]);

  /* ---- 网址导入：转换结果以 Markdown 新标签页打开（分屏视图，标脏） ---- */
  const handleUrlImported = useCallback((result: UrlImportResult) => {
    const newTab: FileTab = {
      ...makeUntitledTab(result.filename),
      content: result.markdown,
      language: 'markdown',
      isDirty: true,
      mdView: 'split',
    };
    setUrlImportOpen(false);
    editor.setTabs(prev => [...prev, newTab]);
    editor.setActiveTabId(newTab.id);
  }, [editor.setActiveTabId, editor.setTabs]);

  /* ---- 从模板新建：开一个带模板内容的未保存标签页（与网址导入同源），按保存时才真正落盘 ---- */
  const handleCreateFromTemplate = useCallback(({ fileName, content }: TemplateCreateArgs) => {
    const newTab: FileTab = {
      ...makeUntitledTab(fileName, content),
      language: 'markdown',
      isDirty: true,
      mdView: 'split',
    };
    setTemplatePickerOpen(false);
    editor.setTabs(prev => [...prev, newTab]);
    editor.setActiveTabId(newTab.id);
  }, [editor.setTabs, editor.setActiveTabId]);

  /* ---- Markdown 导出为单文件 HTML（桌面另存对话框 / 安卓 SAF 新建文档 / 浏览器 Blob 下载） ---- */
  const handleExportHtml = useCallback(async () => {
    const tab = editor.activeTab;
    if (!tab || tab.language !== 'markdown' || tab.binary) return;
    try {
      const { renderMarkdownToHtml } = await import('./lib/markdownHtml');
      const baseName = tab.title.replace(/\.md$/i, '') || 'export';
      const html = await renderMarkdownToHtml(tab.content, { title: baseName, dark: isDarkMode });
      if (IS_ANDROID_APP) {
        const created = await androidCreateDoc(baseName, 'text/html');
        if (!created) return;
        const ok = await androidWriteUri(created.uri, html, 'utf-8', false);
        if (!ok) appAlert(rt('save.errAndroidWrite'));
        return;
      }
      if (isTauri) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const path = await save({
          defaultPath: baseName + '.html',
          filters: [{ name: t('export.htmlFilterName'), extensions: ['html'] }],
        });
        if (!path) return;
        await writeLocalPath(path, html, 'utf-8', false);
        return;
      }
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = baseName + '.html';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      appAlert(t('export.errGeneric', { msg: e?.message ?? String(e) }));
    }
  }, [editor.activeTab, isDarkMode, t]);

  /* ---- 图片本地化：下载 markdown 里的远程图源到 assets/ 并替换为相对路径（桌面）。
     进度与结果统一走右下角通知卡片（同 id 原地替换）：运行中显示进度条，完成后同卡片变汇总 ---- */
  const canLocalizeImages = isTauri && !IS_ANDROID_APP;
  const handleLocalizeImages = useCallback(async () => {
    const tab = editor.activeTab;
    if (!tab || tab.language !== 'markdown' || tab.binary) return;
    if (!tab.path) {
      showNotification({ kind: 'info', title: t('md.localizeTitle'), message: t('md.localizeNeedSave'), timeoutMs: 4000 });
      return;
    }
    /* 前置预检：无远程图源直接提示，避免进度卡片一闪而过 */
    if (collectRemoteImages(tab.content).length === 0) {
      showNotification({ kind: 'info', title: t('md.localizeTitle'), message: t('md.localizeNoRemote'), timeoutMs: 4000 });
      return;
    }
    const dir = dirNameOf(tab.path);
    console.info(`[localize] 开始：${tab.path}，落盘目录 ${dir}`);
    const io: LocalizeIo = {
      download: async (url) => {
        const { invoke } = await import('@tauri-apps/api/core');
        const r = await invoke<{ base64: string; content_type: string }>('http_get_binary', { url });
        return { base64: r.base64, contentType: r.content_type };
      },
      save: async (rel, bytes) => {
        const { invoke } = await import('@tauri-apps/api/core');
        const { writeFile } = await import('@tauri-apps/plugin-fs');
        await invoke('fs_mkdir', { path: `${dir}/assets` });
        await writeFile(`${dir}/${rel}`, bytes);
      },
    };
    try {
      /* 固定 id：运行中每张图原地更新进度条与失败明细，完成后同卡片替换为汇总（自动消失） */
      const ntfId = 'localize-images';
      const base = { id: ntfId, kind: 'info' as const, title: t('md.localizeTitle') };
      showNotification({ ...base, message: t('md.localizeProgress', { i: 0, n: 0 }), progress: { done: 0, total: 0 }, failures: [] });
      const res = await localizeRemoteImages(tab.content, io, (done, total, _current, failures) => {
        showNotification({
          ...base,
          message: t('md.localizeProgress', { i: done, n: total }),
          progress: { done, total },
          failures: [...failures],
        });
      });
      if (res.md !== tab.content) editor.updateTabContent(tab.id, res.md, { major: true });
      const summary = res.failed.length > 0
        ? t('md.localizeDone', { n: res.ok.length, m: res.failed.length })
        : t('md.localizeAllDone', { n: res.ok.length });
      showNotification({
        ...base,
        kind: res.failed.length > 0 ? 'info' : 'success',
        message: res.skipped > 0 ? `${summary}，${t('md.localizeSkipped', { n: res.skipped })}` : summary,
        failures: res.failed,
        timeoutMs: res.failed.length > 0 ? 12000 : 6000,
      });
    } catch (e: any) {
      showNotification({ kind: 'error', title: t('md.localizeTitle'), message: t('md.localizeErr', { msg: e?.message ?? String(e) }), timeoutMs: 6000 });
    }
  }, [editor, t]);

  /* ---- 打印 / 导出 PDF：隐藏 iframe 调起系统打印（安卓无打印对话框，不提供入口） ---- */
  const canPrint = !IS_ANDROID_APP;
  const handlePrint = useCallback(async () => {
    const tab = editor.activeTab;
    if (!tab || tab.binary || tab.largePreview) return;
    try {
      let html: string;
      if (tab.language === 'markdown') {
        const { renderMarkdownToHtml } = await import('./lib/markdownHtml');
        html = await renderMarkdownToHtml(tab.content, {
          title: tab.title.replace(/\.md$/i, '') || tab.title,
          dark: isDarkMode,
        });
      } else if (tab.language === 'csv') {
        html = buildCsvPrintHtml(tab.title, parseCsv(tab.content, detectDelimiter(tab.content)), {
          headerOn: tab.csvHeaderOn ?? true,
          dark: isDarkMode,
        });
      } else {
        html = buildPlainPrintHtml(tab.title, tab.content, isDarkMode);
      }
      await printHtml(html);
    } catch (e: any) {
      appAlert(t('print.errGeneric', { msg: e?.message ?? String(e) }));
    }
  }, [editor.activeTab, isDarkMode, t]);

  /* ---- 分享（平板菜单栏按钮，替代桌面的打印）：系统分享面板送出当前内容。
      Intent extra 走 Binder（约 1MB 上限），超限前端预拦截并提示 ---- */
  const SHARE_MAX_CHARS = 300_000;
  const handleShareTab = useCallback(() => {
    const tab = editor.activeTab;
    const bridge = (window as any).HeidBridge;
    if (!tab || tab.binary || !bridge?.shareText) return;
    if (tab.content.length > SHARE_MAX_CHARS) {
      appAlert(t('share.tooLarge', { size: Math.round(SHARE_MAX_CHARS / 1000) }));
      return;
    }
    bridge.shareText(tab.title, tab.content);
  }, [editor.activeTab, t]);

  /* ---- 状态栏弹出菜单（编码 / 换行符）---- */
  type StatusMenu = null | 'encoding-root' | 'encoding-reopen' | 'encoding-save' | 'eol';
  const [statusMenu, setStatusMenu] = useState<StatusMenu>(null);
  const statusItemCls = cn(
    IS_TOUCH_PRIMARY
      ? "mx-1.5 w-[calc(100%-12px)] min-h-[40px] rounded-lg px-3 text-sm font-medium flex items-center gap-2.5 transition-colors text-left"
      : "mx-1.5 w-[calc(100%-12px)] rounded-lg px-2.5 py-1.5 text-xs font-medium flex items-center gap-2 transition-colors text-left",
    isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
  );

  /* ---- 状态栏光标信息（行/列/选中字符数）---- */
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1, selChars: 0 });
  useEffect(() => {
    setCursorInfo({ line: 1, col: 1, selChars: 0 });
  }, [editor.activeTabId]);

  /* 桌面把本窗口的共享根与标签列表报给链路层（设计稿 §2.3 / §6.1）。
     手机端不报：它恒为客户端，一台手机上都没有暴露过任何文件 */
  useTabReport({
    enabled: isTauri && !IS_ANDROID_APP,
    windowLabel,
    rootPath: treeRootPath,
    tabs: editor.tabs,
    activeTabId: editor.activeTabId,
    cursor: cursorInfo,
  });

  /* ---- render ---- */

  const activeTab = editor.activeTab;
  const isMarkdown = activeTab?.language === 'markdown';

  /* ---- CSV 网格视图：检测分隔符、行列规模、性能闸门 ----
     csvView 未设置时按闸门取默认（超大文件默认文本视图，工具栏可手动切网格） */
  const isCsv = activeTab?.language === 'csv';
  const activeContent = activeTab?.content ?? '';
  const csvDelimiter: CsvDelimiter = useMemo(
    () => (isCsv ? detectDelimiter(activeContent) : ','),
    [isCsv, activeContent],
  );
  const isLargeCsv = !!isCsv && (
    activeContent.length > CSV_GRID_MAX_CHARS
    || activeContent.split('\n').length > CSV_GRID_MAX_ROWS
  );
  const effectiveCsvView = activeTab
    ? (activeTab.csvView ?? (isLargeCsv ? 'text' : 'grid'))
    : 'grid';
  const csvGridActive = !!isCsv && !!activeTab && !activeTab.binary && effectiveCsvView === 'grid';
  const [csvShape, setCsvShape] = useState({ rows: 0, cols: 0, visible: 0 });
  useEffect(() => { setCsvShape({ rows: 0, cols: 0, visible: 0 }); }, [editor.activeTabId]);
  const handleCsvShape = useCallback((rows: number, cols: number, visibleRows?: number) => {
    const visible = visibleRows ?? rows;
    setCsvShape(s => (s.rows === rows && s.cols === cols && s.visible === visible ? s : { rows, cols, visible }));
  }, []);
  /* 网格视图下无光标概念：Ctrl+F 打开查找时自动落到文本视图（查找栏挂在 CodeEditor 上） */
  const [gateBannerClosedId, setGateBannerClosedId] = useState<string | null>(null);
  useEffect(() => {
    if (findState.open && csvGridActive) editor.setCsvState({ csvView: 'text' });
  }, [findState.open, csvGridActive]);

  /* ---- JSON / YAML 结构树视图：可解析且未超性能闸门的文件默认树浏览 ----
     jsonView 未设置时按闸门取默认；解析是否成功由 JsonTreeViewer 兜底（失败显示横幅可切回文本） */
  const structKind: StructKind | null = activeTab && !activeTab.binary && !activeTab.largePreview
    ? kindFromPath(activeTab.path ?? activeTab.title)
    : null;
  const structEligible = !!structKind && activeContent.length <= TREE_MAX_CHARS;
  const effectiveJsonView: JsonViewMode = activeTab
    ? (activeTab.jsonView ?? (structEligible ? 'tree' : 'text'))
    : 'text';
  const jsonTreeActive = structEligible && effectiveJsonView === 'tree';
  const jsonSplitActive = structEligible && effectiveJsonView === 'split';
  /* 结构树视图下 CodeEditor 未挂载：同网格视图处理（查找落到文本视图、状态栏光标段隐藏） */
  useEffect(() => {
    if (findState.open && jsonTreeActive) editor.setJsonView('text');
  }, [findState.open, jsonTreeActive]);

  /* 格式化（缩进规范化）：一次普通编辑（可撤销、变脏），解析失败弹提示 */
  const handleFormatStruct = useCallback(async () => {
    const tab = editor.activeTab;
    if (!tab || !structKind) return;
    try {
      const indent = indentFromSettings(settings.insertSpaces, settings.tabSize);
      const formatted = await formatStructured(tab.content, structKind, indent);
      if (formatted !== tab.content) editor.updateTabContent(tab.id, formatted, { major: true });
    } catch (e: any) {
      appAlert(t('json.formatError', { msg: e?.message ?? String(e) }));
    }
  }, [editor, structKind, settings.insertSpaces, settings.tabSize, t]);

  /* ---- 大文件只读分块预览（第二层）：无编辑器/网格/预览概念，主区域整块让给 LargeFileViewer ---- */
  const isLargePreview = !!activeTab?.largePreview;
  /* 提取片段编辑出口：当前窗口内容进新标签页（普通可编辑标签，走第一层全部能力） */
  const handleExtractFromLarge = useCallback((text: string, fromLine: number, toLine: number, sourceName: string) => {
    const title = t('large.extractedTitle', { name: sourceName, from: fromLine, to: toLine });
    const extracted: FileTab = {
      ...makeUntitledTab(title),
      content: text,
      originalContent: '',
      isDirty: true,
      language: detectLanguageFromPath(sourceName),
    };
    editor.setTabs(prev => [...prev, extracted]);
    editor.setActiveTabId(extracted.id);
  }, [editor, t]);

  /* 手机端无分屏：split 折叠为预览，由底部工具栏在编辑/预览间切换；
     只读 Markdown（更新文档标签）恒为预览——无编辑概念，不给切换入口 */
  const effectiveView: MdViewMode = activeTab
    ? (isMarkdown && activeTab.readOnly ? 'preview'
        : isPhone && activeTab.mdView === 'split' ? 'preview'
        : activeTab.mdView)
    : 'edit';
  const toggleMdView = () => {
    if (!activeTab) return;
    editor.setMdView(effectiveView === 'preview' ? 'edit' : 'preview');
  };

  /* 编辑器面板当前是否渲染（分屏/编辑态 Ctrl+F 搜索源码）；同步进 ref 供 window 快捷键读取。
     CSV 网格 / JSON 结构树视图下 CodeEditor 未挂载，同样视为不可见（状态栏光标段随之隐藏） */
  const editorVisible = !!activeTab && !csvGridActive && !jsonTreeActive && !isLargePreview && !(isMarkdown && effectiveView === 'preview');

  /* 字数统计：Markdown 按 CJK 感知计数，其余按空白分词（200 万字符单次线性扫描，毫秒级） */
  const activeLanguage = activeTab?.language ?? '';
  const wordCountInfo = useMemo(
    () => countWords(activeContent, activeLanguage === 'markdown'),
    [activeContent, activeLanguage],
  );

  /* ---- markdown 预览保活 ----
     记住最近打开的 markdown 标签：切到代码文件或编辑视图时预览只隐藏不卸载，
     切回免全量重解析（MarkdownPreview 的解析是整篇同步的，重挂载是切换卡顿主因）。
     activeTab 是 markdown 时直接用它（同步，避免先渲染旧文档一帧） */
  const [lastMdTabId, setLastMdTabId] = useState<string | null>(null);
  useEffect(() => {
    if (isMarkdown && activeTab) setLastMdTabId(activeTab.id);
  }, [isMarkdown, activeTab]);
  const mdAliveTab = useMemo(() => {
    if (activeTab && isMarkdown) return activeTab;
    return editor.tabs.find(t => t.id === lastMdTabId && t.language === 'markdown') ?? null;
  }, [activeTab, isMarkdown, editor.tabs, lastMdTabId]);
  /* 预览当前是否处于可见形态（分屏 / 纯预览） */
  const previewVisible = isMarkdown && (effectiveView === 'split' || effectiveView === 'preview');

  /* ---- Markdown 大纲侧栏：标题提取 + 点击分流（预览滚动 / 编辑器跳转）；收展由预览右缘常驻把手负责 ----
     滚动跟随高亮由 MarkdownOutlineLive 自持（仅展开时监听预览滚动）：
     高亮不能放 App 级 state——预览每帧都可能滚动，跨标题就全量重渲染 App，
     并击穿预览 memo 触发全篇 markdown 重解析，分屏快速滚动会明显掉帧 */
  const [outlineOpen, setOutlineOpen] = useState(false);
  const previewScrollElRef = useRef<HTMLDivElement | null>(null);
  const getPreviewScroller = useCallback(() => previewScrollElRef.current, []);
  const mdOutline = useMemo(
    () => (isMarkdown && activeTab ? extractHeadings(activeTab.content) : []),
    [isMarkdown, activeTab?.content, activeTab],
  );
  const outlineJumpSeqRef = useRef(0);
  const handleOutlineJump = useCallback((h: MdHeading) => {
    if (previewVisible) previewRef.current?.scrollToOffset(h.offset);
    if (editorVisible) {
      outlineJumpSeqRef.current += 1;
      editor.setTabs(prev => prev.map(t => t.id === editor.activeTabIdRef.current
        ? { ...t, jumpRequest: { line: h.line + 1, col: 1, seq: outlineJumpSeqRef.current } }
        : t));
    }
  }, [previewVisible, editorVisible, editor]);

  /* SVG 标签：源码 + 实时可视化预览工作台（svg 是可编辑的代码，不走图片查看器） */
  const isSvgTab = !!activeTab && !activeTab.readOnly && isSvgPath(activeTab.path ?? activeTab.title);

  const renderMdPreview = () => {
    if (!mdAliveTab) return null;
    return (
      <MarkdownPreview
        ref={previewRef}
        docKey={mdAliveTab.id}
        content={mdAliveTab.content}
        isDarkMode={isDarkMode}
        baseDir={mdAliveTab.path ? dirNameOf(mdAliveTab.path) : undefined}
        onChange={mdAliveTab.readOnly ? undefined : (v) => {
          scheduleRemovedAssetCleanup(dirNameOf(mdAliveTab.path ?? ''), mdAliveTab.content, v);
          editor.updateTabContent(mdAliveTab.id, v, { major: true });
        }}
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        onUndo={editor.handleUndo}
        onRedo={editor.handleRedo}
        onScroller={(el) => { attachPreviewScroller(el); previewScrollElRef.current = el; }}
        onLocalizeImages={canLocalizeImages ? () => { void handleLocalizeImages(); } : undefined}
        findOpen={previewVisible && effectiveView === 'preview' && findState.open ? true : undefined}
        onFindClose={closeFind}
        getPointer={getPointer}
      />
    );
  };

  const renderCsvGrid = () => {
    if (!activeTab) return null;
    return (
      <CsvGridEditor
        key={activeTab.id}
        content={activeTab.content}
        delimiter={csvDelimiter}
        isDarkMode={isDarkMode}
        headerOn={activeTab.csvHeaderOn ?? true}
        manualWidths={activeTab.csvColWidths}
        manualRowHeights={activeTab.csvRowHeights}
        rowH={activeTab.csvRowH}
        wrap={activeTab.csvWrap}
        canvasRows={activeTab.csvCanvasRows}
        canvasCols={activeTab.csvCanvasCols}
        readOnly={!!activeTab.readOnly}
        onChange={(v) => editor.updateTabContent(activeTab.id, v)}
        onHeaderToggle={(on) => editor.setCsvState({ csvHeaderOn: on })}
        onWidthsChange={(w) => editor.setCsvState({ csvColWidths: w })}
        onRowHChange={(h) => editor.setCsvState({ csvRowH: h })}
        onRowHeightsChange={(hs) => editor.setCsvState({ csvRowHeights: hs })}
        onWrapChange={(on) => editor.setCsvState({ csvWrap: on })}
        onCanvasRowsChange={(n) => editor.setCsvState({ csvCanvasRows: n })}
        onCanvasColsChange={(n) => editor.setCsvState({ csvCanvasCols: n })}
        onShape={handleCsvShape}
      />
    );
  };

  const renderJsonTree = () => {
    if (!activeTab || !structKind) return null;
    return (
      <JsonTreeViewer
        key={activeTab.id}
        content={activeTab.content}
        kind={structKind}
        isDarkMode={isDarkMode}
        onFallbackText={() => editor.setJsonView('text')}
        onScroller={jsonSplitActive ? attachJsonTreeScroller : undefined}
      />
    );
  };

  /* ---- Markdown 图片落盘（桌面）/ data URI 回退（浏览器）；安卓不启用 ----
     Ctrl+V 直贴（File）与右键「粘贴图片」（系统剪贴板读图）共用同一条保存链路 */
  const saveMarkdownImageBlob = useCallback(async (blob: Blob): Promise<string | null> => {
    const tab = editor.activeTab;
    if (!tab) return null;
    if (isTauri) {
      if (IS_ANDROID_APP) return null; // SAF 无二进制写桥，不启用
      if (!tab.path) {
        showNotification({ kind: 'info', title: t('md.pasteTitle'), message: t('md.pasteNeedSave'), timeoutMs: 4000 });
        return null;
      }
      try {
        const rel = await savePastedImage(blob, blob.type || 'image/png', dirNameOf(tab.path));
        showNotification({ kind: 'success', title: t('md.pasteTitle'), message: t('md.pasteSaved', { name: rel }), timeoutMs: 4000 });
        return rel;
      } catch (e: any) {
        showNotification({ kind: 'error', title: t('md.pasteTitle'), message: t('md.pasteFailed', { msg: e?.message ?? String(e) }) });
        return null;
      }
    }
    /* 浏览器模式：无盘可落，转 data URI 插入（≤2MB） */
    if (blob.size > DATA_URI_MAX_BYTES) {
      showNotification({ kind: 'info', title: t('md.pasteTitle'), message: t('md.pasteTooLarge'), timeoutMs: 4000 });
      return null;
    }
    try {
      return await blobToDataUrl(blob);
    } catch {
      return null;
    }
  }, [editor.activeTab, t]);

  const handleMarkdownImagePaste = useCallback(
    (file: File) => saveMarkdownImageBlob(file),
    [saveMarkdownImageBlob],
  );

  /* 右键「粘贴图片」：桌面经 clipboard-manager readImage（RGBA → canvas → PNG）；
     浏览器经 navigator.clipboard.read。无图返回 null（菜单项静默结束） */
  const handlePasteImageFromClipboard = useCallback(async (): Promise<string | null> => {
    let blob: Blob | null = null;
    try {
      if (isTauri && !IS_ANDROID_APP) {
        const { readImage } = await import('@tauri-apps/plugin-clipboard-manager');
        const img = await readImage() as any;
        /* 核心 Image 是 Rust 资源句柄：rgba() 与 size() 都是异步方法（没有 width/height 属性） */
        const rgba = typeof img.rgba === 'function' ? await img.rgba() : img.rgba;
        const size = typeof img.size === 'function' ? await img.size() : img.size;
        const w = size?.width;
        const h = size?.height;
        if (!rgba || !w || !h) return null;
        blob = await rgbaToPngBlob(new Uint8ClampedArray(rgba), w, h);
      } else if (!isTauri && navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const type = item.types.find(tp => tp.startsWith('image/'));
          if (type) { blob = await item.getType(type); break; }
        }
      }
    } catch {
      return null;
    }
    if (!blob) return null;
    return saveMarkdownImageBlob(blob);
  }, [saveMarkdownImageBlob]);

  /* ---- 删除文档中的受管理图片后自动清理本地文件（粘贴/本地化生成的 assets 文件） ----
     防抖 8s：撤销把引用写回则放弃删除；仅桌面；只删本应用生成的文件名。
     引用检查两级：先查内存里打开的标签页，再后台扫描目录下全部 md 文件
     （读盘经 Tauri IPC 在原生线程完成，主线程仅子串匹配，命中即止不阻塞 UI） */
  const assetCleanupTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const scheduleRemovedAssetCleanup = useCallback((docDir: string, oldMd: string, newMd: string) => {
    if (!isTauri || IS_ANDROID_APP || !docDir) return;
    const removed = removedManagedImages(oldMd, newMd);
    if (removed.length === 0) return;
    for (const rel of removed) {
      const key = `${docDir}|${rel}`;
      const timers = assetCleanupTimersRef.current;
      const prev = timers.get(key);
      if (prev) clearTimeout(prev);
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        void (async () => {
          const referencedInOpenTabs = () => editor.tabsRef.current.some(tb =>
            tb.path && dirNameOf(tb.path) === docDir && collectManagedImages(tb.content).has(rel));
          if (referencedInOpenTabs()) return;
          const dir = docDir.replace(/[\\/]+$/, '');
          const sep = dir.includes('\\') ? '\\' : '/';
          try {
            const { readDir, readTextFile } = await import('@tauri-apps/plugin-fs');
            for (const entry of await readDir(dir)) {
              if (entry.isDirectory || !entry.name || !(/\.md$/i.test(entry.name) || /\.markdown$/i.test(entry.name))) continue;
              if ((await readTextFile(`${dir}${sep}${entry.name}`)).includes(rel)) {
                console.info('[assets] 保留：目录内仍被引用', rel, '←', entry.name);
                return;
              }
              if (referencedInOpenTabs()) return; /* 扫描期间引用被写回（撤销） */
            }
          } catch (e) {
            console.warn('[assets] 引用扫描失败，保守保留文件:', rel, e);
            return;
          }
          try {
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('fs_delete', { path: `${dir}${sep}${rel.replaceAll('/', sep)}`, isDir: false });
          } catch (e) {
            console.warn('清理已删除图片失败:', rel, e);
          }
        })();
      }, 8000));
    }
  }, [editor.tabsRef]);

  const renderEditor = () => {
    if (!activeTab) return null;
    return (
      <CodeEditor
        key={activeTab.id}
        value={activeTab.content}
        language={activeTab.language}
        isDarkMode={isDarkMode}
        editable={!activeTab.readOnly}
        editorSettings={settings}
        lowPerf={!!activeTab.large}
        onChange={(v, meta) => {
          if (isMarkdown) scheduleRemovedAssetCleanup(dirNameOf(activeTab.path ?? ''), activeTab.content, v);
          editor.updateTabContent(activeTab.id, v, meta);
        }}
        onSave={file.handleSave}
        onScroller={(el) => { attachEditorScroller(el); attachJsonEditorScroller(el); bindLogScroller(activeTab.linkLog ? el : null); }}
        onCursor={setCursorInfo}
        find={findState.open ? findState : undefined}
        onFindClose={closeFind}
        onFindOpen={() => openFind(false, false)}
        getPointer={getPointer}
        jumpTo={activeTab.jumpRequest}
        onJumpDone={() => editor.setTabs(prev => prev.map(tb => tb.id === activeTab.id ? { ...tb, jumpRequest: undefined } : tb))}
        history={{ canUndo: editor.canUndo, canRedo: editor.canRedo, onUndo: editor.handleUndo, onRedo: editor.handleRedo }}
        markdownMenu={isMarkdown && !activeTab.readOnly
          ? { canUndo: editor.canUndo, canRedo: editor.canRedo, onUndo: editor.handleUndo, onRedo: editor.handleRedo }
          : undefined}
        onImagePaste={isMarkdown && !activeTab.readOnly && !IS_ANDROID_APP ? handleMarkdownImagePaste : undefined}
        onPasteImage={isMarkdown && !activeTab.readOnly && !IS_ANDROID_APP ? handlePasteImageFromClipboard : undefined}
      />
    );
  };

  /* 状态栏弹出菜单（编码 / 换行符）：桌面状态栏与手机精简条共用（锚定在各自条内） */
  const statusMenuPanel = !statusMenu || !activeTab ? null : (
    <>
      <div className="fixed inset-0 z-40" onClick={() => setStatusMenu(null)} />
      <div className={cn(
        "absolute bottom-full mb-1 right-2 z-50 w-56 rounded-xl border shadow-xl backdrop-blur-md py-1 flex flex-col",
        isDarkMode ? "border-zinc-700/70 bg-zinc-800/70" : "border-zinc-200/80 bg-white/70"
      )}>
        {statusMenu === 'encoding-root' && (<>
          <div className={cn("px-3 py-1 text-[10px]", isDarkMode ? "text-zinc-500" : "text-zinc-400")}>{t('status.encoding')}</div>
          <button
            onClick={() => setStatusMenu('encoding-reopen')}
            className={statusItemCls}
          >
            <RotateCcw size={12} className="shrink-0" />
            {t('status.reopenAsMenu')}
          </button>
          <button
            onClick={() => setStatusMenu('encoding-save')}
            disabled={!activeTab.path || activeTab.readOnly}
            className={cn(statusItemCls, "disabled:opacity-40")}
          >
            <Save size={12} className="shrink-0" />
            {t('status.convertSaveMenu')}
          </button>
          {!activeTab.path && (
            <div className={cn("px-3 py-1 text-[10px]", isDarkMode ? "text-zinc-500" : "text-zinc-400")}>
              {t('status.noPathEncoding')}
            </div>
          )}
        </>)}
        {(statusMenu === 'encoding-reopen' || statusMenu === 'encoding-save') && (
          <>
            <div className={cn("px-3 py-1 text-[10px]", isDarkMode ? "text-zinc-500" : "text-zinc-400")}>
              {statusMenu === 'encoding-reopen' ? t('status.reopenAsTitle') : t('status.convertSaveTitle')}
            </div>
            {ENCODING_OPTIONS.map(opt => (
              <button
                key={opt.id}
                onClick={() => {
                  setStatusMenu(null);
                  if (statusMenu === 'encoding-reopen') void file.reopenWithEncoding(activeTab, opt.id);
                  else void file.convertEncoding(activeTab, opt.id);
                }}
                className={cn(statusItemCls, "justify-between")}
              >
                <span className="flex items-center gap-2">
                  {opt.id === 'utf-8' && activeTab.bom ? 'UTF-8 BOM' : opt.label}
                </span>
                {opt.id === activeTab.encoding && <span className="text-emerald-500">✓</span>}
              </button>
            ))}
          </>
        )}
        {statusMenu === 'eol' && (<>
          <div className={cn("px-3 py-1 text-[10px]", isDarkMode ? "text-zinc-500" : "text-zinc-400")}>{t('status.eol')}</div>
          {(['lf', 'crlf', 'cr'] as LineEnding[]).map(e => (
            <button
              key={e}
              onClick={() => { setStatusMenu(null); file.setTabEol(activeTab, e); }}
              className={cn(statusItemCls, "justify-between")}
            >
              <span>{EOL_LABELS[e]}{e === 'lf' ? t('status.eolLfNote') : e === 'crlf' ? t('status.eolCrLfNote') : t('status.eolCrNote')}</span>
              {activeTab.eol === e && <span className="text-emerald-500">✓</span>}
            </button>
          ))}
        </>)}
      </div>
    </>
  );

  return (
    <I18nProvider lang={lang}>
    <div
      className={cn(
        "heid-app-root flex flex-col overflow-hidden relative",
        isDarkMode ? "bg-zinc-900 text-zinc-200" : "bg-zinc-50 text-zinc-800"
      )}
      /* 安卓键盘弹出时整列收缩（--heid-kb 由 MainActivity 经 IME insets 注入），
         底部工具栏/信息栏随之浮在键盘上方，编辑器光标不被遮挡 */
      style={{ paddingBottom: 'var(--heid-kb, 0px)' }}
    >
      {/* 标题栏：手机端用 TopAppBar 取代自绘标题栏 + 菜单栏；桌面与安卓平板保留原布局 */}
      {isPhone ? (
        <TopAppBar
          isDarkMode={isDarkMode}
          title={activeTab?.title ?? 'H.I.D.E'}
          isDirty={!!activeTab?.isDirty}
          isMarkdown={!!isMarkdown}
          saving={file.saving}
          tabCount={editor.tabs.length}
          onOpenTabs={() => setTabSheetOpen(true)}
          onNew={file.handleNewFile}
          onSaveAs={file.handleSaveAs}
          onImportUrl={isTauri ? () => setUrlImportOpen(true) : undefined}
          onOpenDiff={() => setDiffModalOpen(true)}
          /* 手机顶栏的互联入口：没连着时是「扫一扫」（点下去直接开相机），
             连着时换成状态按钮（点下去是设置里那一格：断开 / 浏览那台电脑的文件）。
             扫成功的去向不再是「电脑上正打开的文件」那一屏，而是交接：
             桌面上正看着的那一份直接摊开，其余桌面标签排进标签条（见 beginHandoff） */
          linkSlot={linkOffline ? (
            <ScanLinkEntry
              dark={isDarkMode}
              offline={linkOffline}
              open={scanOpen}
              onOpenChange={setScanOpen}
              onHandoff={beginHandoff}
              onStatus={showDeviceLink}
            />
          ) : undefined}
          onInsertTable={() => { if (isMarkdown) previewRef.current?.insertTable(); }}
          onInsertImage={() => { if (isMarkdown) previewRef.current?.openImageModal(); }}
          onSettings={() => setSettingsOpen(true)}
          onShortcuts={() => setShortcutsOpen(true)}
          onAbout={() => setAboutOpen(true)}
          canToggleView={!!isMarkdown && !activeTab?.readOnly}
          view={effectiveView === 'preview' ? 'preview' : 'edit'}
          onToggleView={toggleMdView}
          csvView={isCsv && activeTab && !activeTab.binary ? effectiveCsvView : undefined}
          onToggleCsvView={() => editor.setCsvState({ csvView: effectiveCsvView === 'grid' ? 'text' : 'grid' })}
        />
      ) : (
      <div
        data-tauri-drag-region={!IS_ANDROID_APP}
        className={cn(
          "border-b flex items-center pl-3 gap-1.5 shrink-0 select-none",
          IS_TOUCH_PRIMARY ? "h-12" : "h-10",
          isDarkMode ? "border-zinc-700 bg-zinc-800" : "border-zinc-200 bg-white"
        )}
        /* 安卓边到边：标题栏向下让出系统状态栏高度（var 仅安卓注入，桌面回退 0） */
        style={{
          height: `calc(${IS_TOUCH_PRIMARY ? '3rem' : '2.5rem'} + var(--heid-safe-top, 0px))`,
          paddingTop: 'var(--heid-safe-top, 0px)',
        }}
      >
        <div className="flex items-center gap-2 shrink-0" data-tauri-drag-region={!IS_ANDROID_APP}>
          <HeidMark className="w-10 h-3.5 shrink-0" />
          <span className="text-sm font-semibold tracking-tight" data-tauri-drag-region={!IS_ANDROID_APP}>H.I.D.E</span>
        </div>

        {/* 标签页：渲染与拖拽手势在 TabBar（栏内重排 / 拖出脱离成窗 / 跨窗口合并） */}
        <TabBar
          tabs={editor.tabs}
          activeTabId={editor.activeTabId}
          isDarkMode={isDarkMode}
          conflictedIds={conflictedIds}
          canDetach={canMultiWindow}
          newTabTitle={`${t('menu.newFile')}${showKbdHints ? ' (Ctrl+N)' : ''}`}
          onSelect={editor.setActiveTabId}
          onCloseTab={(id) => { void file.closeTab(id); }}
          onContextMenu={(x, y, tabId) => setTabMenu({ x, y, tabId })}
          onNewTab={file.handleNewFile}
          onMoveTab={handleMoveTab}
          onNativeDragStart={handleNativeDragStart}
          onNativeDragEnd={handleNativeDragEnd}
          onNativeDragCancel={handleNativeDragCancel}
          onAdoptForeignDrop={handleAdoptForeignDrop}
        />

        <div className="flex-1 h-full" data-tauri-drag-region={!IS_ANDROID_APP} />

        {!IS_ANDROID_APP && <WindowControls isDarkMode={isDarkMode} />}
      </div>
      )}

      {/* 菜单栏（手机端由顶栏取代） */}
      {!isPhone && (
      <div
        className={cn(
          "border-b flex items-center px-2 shrink-0 relative select-none",
          IS_TOUCH_PRIMARY ? "h-14" : "h-9",
          isDarkMode ? "border-zinc-700 bg-zinc-800/60" : "border-zinc-200 bg-zinc-100/60"
        )}
      >
        <button
          ref={menuRef}
          onClick={() => setMenuOpen(v => !v)}
          className={cn(
            IS_TOUCH_PRIMARY
              ? "w-12 h-12 rounded-md transition-colors flex items-center justify-center"
              : "p-1.5 rounded-md transition-colors flex items-center gap-1 text-xs",
            menuOpen
              ? (isDarkMode ? "bg-zinc-700 text-zinc-200" : "bg-zinc-200 text-zinc-700")
              : (isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500")
          )}
          title={t('menu.menuLabel')}
        >
          <Menu size={IS_TOUCH_PRIMARY ? 18 : 15} />
        </button>

        {/* 设备互联一级入口（v1.5）：内容仍是设置里那一整块，点开是贴着按钮的浮层。
            状态与状态栏那条「手机可访问」标记读同一份 link_status。
            安卓平板宽度下走的也是这颗（`IS_ANDROID_APP` 才是客户端那半栏的判据，
            不是窗口宽度）—— 所以「电脑上正打开的文件」的回调必须一起传，
            2026-09-26 在 1280 模拟器壳上就是这么抓到漏接的 */}
        {isTauri && (
          <DeviceLinkMenuButton
            dark={isDarkMode}
            offline={linkOffline}
            onHandoff={beginHandoff}
            onBrowseRemote={openRemoteTree}
            onShowRemoteTabs={showRemoteTabs}
            onShowLog={openLinkLog}
          />
        )}

        {/* 文件夹树入口：桌面保持 PanelLeft 图标开关。平板把打开/关闭文件夹从主菜单
            提取为菜单栏常驻图标按钮（与菜单栏其他按钮同为纯图标、48px 触控目标）：
            无根目录=打开文件夹（唤起系统目录选择）；有根目录=点击开合树+旁置关闭 */}
        {IS_TOUCH_PRIMARY ? (
          <>
            {isTauri && (
              <button
                onClick={treeRootPath ? handleToggleTree : () => void chooseTreeFolder()}
                aria-label={treeRootPath ? t('tree.toggle') : t('tree.openFolder')}
                title={treeRootPath ? t('tree.toggle') : t('tree.openFolder')}
                className={cn(
                  "ml-1 w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0",
                  treeOpen
                    ? (isDarkMode ? "bg-zinc-700 text-zinc-200" : "bg-zinc-200 text-zinc-700")
                    : (isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500")
                )}
              >
                {/* PanelLeft=侧栏开关语义，把 FolderOpen 让给「打开文件」 */}
                <PanelLeft size={20} />
              </button>
            )}
            {/* 关闭文件夹：仅保留文件树头部那一个（菜单栏不再重复放） */}
          </>
        ) : (
          <button
            onClick={handleToggleTree}
            title={t('tree.toggle')}
            className={cn(
              "ml-1 p-1.5 rounded-md flex items-center justify-center transition-colors shrink-0",
              treeOpen
                ? (isDarkMode ? "bg-zinc-700 text-zinc-200" : "bg-zinc-200 text-zinc-700")
                : (isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500")
            )}
          >
            <PanelLeft size={15} />
          </button>
        )}

        {/* 平板：高频文件/编辑操作从主菜单拆分为菜单栏常驻图标按钮（用户反馈：平板
            菜单栏空间富余，逐个开菜单太慢）；更低频的（最近/另存为/快捷键/关于）
            仍留在主菜单。打印在安卓无入口，平板以「分享」（系统分享面板）替代 */}
        {IS_TOUCH_PRIMARY && (
          <>
            <button
              onClick={file.handleOpenFile}
              aria-label={t('menu.openFile')}
              title={showKbdHints ? `${t('menu.openFile')} (Ctrl+O)` : t('menu.openFile')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <FolderOpen size={20} />
            </button>
            <button
              onClick={file.handleSave}
              disabled={!activeTab || activeTab.readOnly || file.saving}
              aria-label={t('menu.save')}
              title={showKbdHints ? `${t('menu.save')} (Ctrl+S)` : t('menu.save')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <Save size={20} />
            </button>
            <button
              onClick={() => editor.handleUndo()}
              disabled={!editor.canUndo}
              aria-label={t('menu.undo')}
              title={showKbdHints ? `${t('menu.undo')} (Ctrl+Z)` : t('menu.undo')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <Undo2 size={20} />
            </button>
            <button
              onClick={() => editor.handleRedo()}
              disabled={!editor.canRedo}
              aria-label={t('menu.redo')}
              title={showKbdHints ? `${t('menu.redo')} (Ctrl+Y)` : t('menu.redo')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <Redo2 size={20} />
            </button>
          </>
        )}

        <div className="flex-1" />

        {/* 低频四项（查找 / 从网址导入 / 分享 / 导出 HTML）收到这一行右半区的开头、
            Diff 的左侧：它们不如打开、保存、撤销常用，摆在左侧把高频项挤到中间 */}
        {IS_TOUCH_PRIMARY && (
          <>
            {/* 查找：手机端在底部工具栏有入口，平板此前只有 Ctrl+F 和编辑器长按菜单——
                平板多半没接实体键盘，等于没有入口。与手机走同一个 openFind，
                编辑/预览态自动分流到对应的查找栏 */}
            <button
              onClick={() => openFind(false, false)}
              disabled={!activeTab || !!activeTab.largePreview}
              aria-label={t('common.find')}
              title={showKbdHints ? `${t('common.find')} (Ctrl+F)` : t('common.find')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <Search size={20} />
            </button>
            {isTauri && (
              <button
                onClick={() => setUrlImportOpen(true)}
                aria-label={t('import.menu')}
                title={t('import.menu')}
                className={cn(
                  "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0",
                  isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
                )}
              >
                <Link2 size={19} />
              </button>
            )}
            <button
              onClick={handleShareTab}
              disabled={!activeTab || !!activeTab.binary}
              aria-label={t('share.menu')}
              title={t('share.menu')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <Share2 size={19} />
            </button>
            <button
              onClick={() => void handleExportHtml()}
              disabled={!isMarkdown || !!activeTab?.binary}
              aria-label={t('export.htmlMenu')}
              title={t('export.htmlMenu')}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
              )}
            >
              <FileDown size={19} />
            </button>
          </>
        )}

        {/* Diff 时间线入口（外部修改 + 软件内编辑）：按钮常驻；
            角标只统计外部修改——激活文件自己的未处理条数，切换标签页即切换提醒，
            其他文件的冲突仍以标签页橙点提示。软件内记录不提醒，按需打开查看 */}
        <button
          onClick={() => setDiffModalOpen(true)}
          className={cn(
            "relative mr-2 rounded-md transition-colors shrink-0",
            IS_TOUCH_PRIMARY ? "w-12 h-12 flex items-center justify-center" : "p-1.5",
            isDarkMode ? "hover:bg-zinc-600/70 text-zinc-300" : "hover:bg-zinc-200/70 text-zinc-600"
          )}
          title={activeTab ? t('diff.entryTitle', { name: activeTab.title }) : t('diff.menuTitle')}
        >
          <GitCompare size={IS_TOUCH_PRIMARY ? 19 : 15} />
          {activePendingDiffs > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-orange-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
              {activePendingDiffs > 99 ? '99+' : activePendingDiffs}
            </span>
          )}
        </button>

        {/* Markdown 视图三档切换：编辑 | 分屏 | 预览（仅 markdown 文件显示）；大纲收展由预览右缘的常驻把手负责 */}
        {/* Markdown 视图三档切换：编辑 | 分屏 | 预览（仅可编辑的 markdown 文件显示；只读文档恒为预览） */}
        {isMarkdown && activeTab && !activeTab.readOnly && (
          <>
          <div
            role="group"
            aria-label={t('view.mdViewAria')}
            className={cn(
              "flex items-center rounded-full p-0.5 mr-2 shrink-0",
              isDarkMode ? "bg-zinc-700/60" : "bg-zinc-200/80"
            )}
          >
            {([
              { mode: 'edit', icon: Pencil, title: t('common.edit') },
              { mode: 'split', icon: Columns2, title: t('view.split') },
              { mode: 'preview', icon: Eye, title: t('common.preview') },
            ] as const).map(({ mode: m, icon: Icon, title }) => {
              const active = activeTab.mdView === m;
              return (
                <button
                  key={m}
                  onClick={() => editor.setMdView(m)}
                  title={title}
                  className={cn(
                    IS_TOUCH_PRIMARY ? "w-12 h-12" : "w-7 h-6",
                    "rounded-full flex items-center justify-center transition-all",
                    active
                      ? cn("shadow-sm", isDarkMode ? "bg-zinc-600 text-zinc-100" : "bg-white text-zinc-700")
                      : (isDarkMode ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-500 hover:text-zinc-700")
                  )}
                >
                  <Icon size={IS_TOUCH_PRIMARY ? 15 : 13} />
                </button>
              );
            })}
          </div>
          </>
        )}

        {/* CSV 视图两档切换：网格 | 文本（仅 csv 文件显示） */}
        {isCsv && activeTab && (
          <div
            role="group"
            aria-label={t('csv.viewAria')}
            className={cn(
              "flex items-center rounded-full p-0.5 mr-2 shrink-0",
              isDarkMode ? "bg-zinc-700/60" : "bg-zinc-200/80"
            )}
          >
            {([
              { mode: 'grid', icon: Table, title: t('csv.grid') },
              { mode: 'text', icon: Code, title: t('csv.text') },
            ] as const).map(({ mode: m, icon: Icon, title }) => {
              const active = effectiveCsvView === m;
              return (
                <button
                  key={m}
                  onClick={() => editor.setCsvState({ csvView: m })}
                  title={title}
                  className={cn(
                    IS_TOUCH_PRIMARY ? "w-12 h-12" : "w-7 h-6",
                    "rounded-full flex items-center justify-center transition-all",
                    active
                      ? cn("shadow-sm", isDarkMode ? "bg-zinc-600 text-zinc-100" : "bg-white text-zinc-700")
                      : (isDarkMode ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-500 hover:text-zinc-700")
                  )}
                >
                  <Icon size={IS_TOUCH_PRIMARY ? 15 : 13} />
                </button>
              );
            })}
          </div>
        )}

        {/* JSON / YAML 视图两档切换：结构树 | 文本（可解析且未超闸门时显示，附格式化入口） */}
        {structEligible && activeTab && (
          <div className="flex items-center gap-1 mr-2 shrink-0">
            <div
              role="group"
              aria-label={t('json.viewAria')}
              className={cn(
                "flex items-center rounded-full p-0.5",
                isDarkMode ? "bg-zinc-700/60" : "bg-zinc-200/80"
              )}
            >
              {([
                { mode: 'tree', icon: Braces, title: t('json.tree') },
                { mode: 'split', icon: Columns2, title: t('json.split') },
                { mode: 'text', icon: Code, title: t('csv.text') },
              ] as const).map(({ mode: m, icon: Icon, title }) => {
                const active = effectiveJsonView === m;
                return (
                  <button
                    key={m}
                    onClick={() => editor.setJsonView(m)}
                    title={title}
                    className={cn(
                      cn(IS_TOUCH_PRIMARY ? "w-12 h-12" : "w-7 h-6", "rounded-full flex items-center justify-center transition-all"),
                      active
                        ? cn("shadow-sm", isDarkMode ? "bg-zinc-600 text-zinc-100" : "bg-white text-zinc-700")
                        : (isDarkMode ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-500 hover:text-zinc-700")
                    )}
                  >
                    <Icon size={IS_TOUCH_PRIMARY ? 15 : 13} />
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => void handleFormatStruct()}
              disabled={!!activeTab.readOnly}
              className={cn(
                IS_TOUCH_PRIMARY ? "w-12 h-12 flex items-center justify-center" : "p-1.5",
                "rounded-md transition-colors shrink-0 disabled:opacity-40",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-300" : "hover:bg-zinc-200 text-zinc-600"
              )}
              title={t('json.format')}
            >
              <Wand2 size={IS_TOUCH_PRIMARY ? 18 : 14} />
            </button>
          </div>
        )}

        {/* 主题三档切换：浅色 | 跟随系统 | 深色（安卓始终跟随系统，无此入口） */}
        {!IS_ANDROID_APP && (
        <div
          role="group"
          aria-label={t('theme.modeAria')}
          className={cn(
            "flex items-center rounded-full p-0.5 shrink-0",
            isDarkMode ? "bg-zinc-700/60" : "bg-zinc-200/80"
          )}
        >
          {([
            { mode: 'light', icon: Sun, title: t('theme.tipLight'), activeColor: 'text-amber-500' },
            { mode: 'system', icon: SunMoon, title: t('theme.tipSystem'), activeColor: isDarkMode ? 'text-zinc-100' : 'text-zinc-700' },
            { mode: 'dark', icon: Moon, title: t('theme.tipDark'), activeColor: 'text-indigo-400' },
          ] as const).map(({ mode: m, icon: Icon, title, activeColor }) => {
            const active = themeMode === m;
            return (
              <button
                key={m}
                onClick={() => setThemeMode(m)}
                title={title}
                className={cn(
                  cn(IS_TOUCH_PRIMARY ? "w-12 h-12" : "w-7 h-6", "rounded-full flex items-center justify-center transition-all"),
                  active
                    ? cn("shadow-sm", isDarkMode ? "bg-zinc-600" : "bg-white", activeColor)
                    : (isDarkMode ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-500 hover:text-zinc-700")
                )}
              >
                <Icon size={IS_TOUCH_PRIMARY ? 15 : 13} />
              </button>
            );
          })}
        </div>
        )}

        {menuOpen && (
          <div ref={menuPanelRef} className={cn(
            "absolute left-2 top-full -mt-px z-50 w-52 rounded-xl border shadow-xl backdrop-blur-md py-1 flex flex-col",
            isDarkMode ? "border-zinc-700/70 bg-zinc-800/70" : "border-zinc-200/80 bg-white/70"
          )}>
            {/* 以下高频项平板已拆分为菜单栏常驻图标按钮，仅桌面保留在菜单里 */}
            {!IS_TOUCH_PRIMARY && (
            <button
              onClick={() => { setMenuOpen(false); file.handleOpenFile(); }}
              className={cn(
                MENU_ITEM_CLS,
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <FolderOpen size={14} />
              {t('menu.openFile')}
              {showKbdHints && <span className="ml-auto text-[10px] opacity-50">Ctrl+O</span>}
            </button>
            )}
            {/* 打开/关闭文件夹：平板已提取为菜单栏常驻按钮，仅桌面保留在菜单里 */}
            {isTauri && !IS_TOUCH_PRIMARY && (
              <button
                onClick={() => { setMenuOpen(false); void chooseTreeFolder(); }}
                className={cn(
                  MENU_ITEM_CLS,
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <FolderOpen size={14} />
                {t('tree.openFolder')}
              </button>
            )}
            {isTauri && !IS_TOUCH_PRIMARY && treeRootPath && (
              <button
                onClick={() => { setMenuOpen(false); handleTreeRootChange(null); }}
                className={cn(
                  MENU_ITEM_CLS,
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <FolderX size={14} />
                {t('tree.closeFolder')}
              </button>
            )}
            {/* 最近打开（二级菜单，悬停/点击展开；portal 渲染到 body——
                嵌套在主菜单面板内时子元素的 backdrop-filter 采不到面板外的内容，毛玻璃会失效） */}
            <div
              onMouseEnter={openRecentSub}
              onMouseLeave={scheduleCloseRecentSub}
            >
              <button
                ref={recentTriggerRef}
                onClick={() => setRecentSubOpen(v => !v)}
                disabled={file.recentFiles.length === 0}
                className={cn(
                  MENU_ITEM_CLS, "disabled:opacity-40 disabled:pointer-events-none",
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <History size={14} />
                {t('menu.recent')}
                <ChevronRight size={12} className="ml-auto opacity-50" />
              </button>
              {recentSubOpen && file.recentFiles.length > 0 && recentSubPos && createPortal(
                <div
                  ref={recentSubRef}
                  onMouseEnter={openRecentSub}
                  onMouseLeave={scheduleCloseRecentSub}
                  className={cn(
                    "fixed z-[70] w-64 rounded-xl border shadow-xl backdrop-blur-md py-1 flex flex-col",
                    isDarkMode ? "border-zinc-700/70 bg-zinc-800/70" : "border-zinc-200/80 bg-white/70"
                  )}
                  style={recentSubPos}
                >
                    {file.recentFiles.slice(0, 10).map(f => (
                      <button
                        key={f.path}
                        onClick={() => { setMenuOpen(false); void file.openPathIntoTab(f.path); }}
                        className={cn(
                          MENU_ITEM_LIGHT_CLS,
                          isDarkMode ? "hover:bg-zinc-600/70 text-zinc-300" : "hover:bg-zinc-200/70 text-zinc-600"
                        )}
                        title={f.path}
                      >
                        <FileText size={13} className="shrink-0 opacity-60" />
                        <span className="truncate">{f.name}</span>
                      </button>
                    ))}
                    <div className={cn("h-px mx-2 my-1", isDarkMode ? "bg-zinc-700" : "bg-zinc-200")} />
                    <button
                      onClick={() => { file.setRecentFiles(clearRecentFiles()); }}
                      className={cn(
                        MENU_ITEM_CLS,
                        isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                      )}
                    >
                      <Trash2 size={13} />
                      {t('menu.clearRecent')}
                    </button>
                </div>,
                document.body
              )}
            </div>
            {!IS_TOUCH_PRIMARY && isTauri && (
              <button
                onClick={() => { setMenuOpen(false); setTemplatePickerOpen(true); }}
                className={cn(
                  MENU_ITEM_CLS,
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <LayoutTemplate size={14} />
                {t('menu.newFromTemplate')}
              </button>
            )}
            <div className={cn("h-px mx-2 my-1", isDarkMode ? "bg-zinc-700" : "bg-zinc-200")} />
            {!IS_TOUCH_PRIMARY && (
            <button
              onClick={() => { setMenuOpen(false); file.handleSave(); }}
              disabled={!activeTab || activeTab.readOnly || file.saving}
              className={cn(
                MENU_ITEM_CLS, "disabled:opacity-40",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <Save size={14} />
              {t('menu.save')}
              {showKbdHints && <span className="ml-auto text-[10px] opacity-50">Ctrl+S</span>}
            </button>
            )}
            <button
              onClick={() => { setMenuOpen(false); file.handleSaveAs(); }}
              disabled={!activeTab || activeTab.readOnly || file.saving}
              className={cn(
                MENU_ITEM_CLS, "disabled:opacity-40",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <SaveAll size={14} />
              {t('menu.saveAs')}
              {showKbdHints && <span className="ml-auto text-[10px] opacity-50">Ctrl+Shift+S</span>}
            </button>
            {/* 导出 HTML：平板已提取为菜单栏按钮（仅 markdown 可用），仅桌面保留在菜单里 */}
            {!IS_TOUCH_PRIMARY && (
            <button
              onClick={() => { setMenuOpen(false); void handleExportHtml(); }}
              disabled={!isMarkdown || !!activeTab?.binary}
              className={cn(
                MENU_ITEM_CLS, "disabled:opacity-40",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <FileDown size={14} />
              {t('export.htmlMenu')}
            </button>
            )}
            {canPrint && (
              <button
                onClick={() => { setMenuOpen(false); void handlePrint(); }}
                disabled={!activeTab || !!activeTab.binary || !!activeTab.largePreview}
                className={cn(
                  MENU_ITEM_CLS, "disabled:opacity-40",
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <Printer size={14} />
                {t('menu.print')}
                {showKbdHints && <span className="ml-auto text-[10px] opacity-50">Ctrl+P</span>}
              </button>
            )}
            {!IS_TOUCH_PRIMARY && isTauri && (
              <button
                onClick={() => { setMenuOpen(false); setUrlImportOpen(true); }}
                className={cn(
                  MENU_ITEM_CLS,
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <Link2 size={14} />
                {t('import.menu')}
              </button>
            )}
            {!IS_TOUCH_PRIMARY && <div className={cn("h-px mx-2 my-1", isDarkMode ? "bg-zinc-700" : "bg-zinc-200")} />}
            {!IS_TOUCH_PRIMARY && (
            <button
              onClick={() => { setMenuOpen(false); editor.handleUndo(); }}
              disabled={!editor.canUndo}
              className={cn(
                MENU_ITEM_CLS, "disabled:opacity-40",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <Undo2 size={14} />
              {t('menu.undo')}
              {showKbdHints && <span className="ml-auto text-[10px] opacity-50">Ctrl+Z</span>}
            </button>
            )}
            {!IS_TOUCH_PRIMARY && (
            <button
              onClick={() => { setMenuOpen(false); editor.handleRedo(); }}
              disabled={!editor.canRedo}
              className={cn(
                MENU_ITEM_CLS, "disabled:opacity-40",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <Redo2 size={14} />
              {t('menu.redo')}
              {showKbdHints && <span className="ml-auto text-[10px] opacity-50">Ctrl+Y</span>}
            </button>
            )}
            {!IS_TOUCH_PRIMARY && <div className={cn("h-px mx-2 my-1", isDarkMode ? "bg-zinc-700" : "bg-zinc-200")} />}
            {/* 设置：用户反馈收回菜单（此前曾在平板菜单栏） */}
            <button
              onClick={() => { setMenuOpen(false); setSettingsOpen(true); }}
              className={cn(
                MENU_ITEM_CLS,
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <Settings size={14} />
              {t('menu.settings')}
            </button>
            <button
              onClick={() => { setMenuOpen(false); setShortcutsOpen(true); }}
              className={cn(
                MENU_ITEM_CLS,
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <Keyboard size={14} />
              {t('menu.shortcuts')}
            </button>
            {/* 检查更新：更新提示过去只有左下角那张卡片，卡片被「忽略此版本」压掉后就再无任何入口，
                连"去哪儿主动检查"都只能翻到「关于」弹窗里才发现。菜单给一颗常驻的，
                点下去打开「关于」并当场检查，结果就在同一屏（浏览器模式没有更新通道，不出现） */}
            {isTauri && (
              <button
                onClick={() => { setMenuOpen(false); setAboutOpen(true); updater.checkManually(); }}
                className={cn(
                  MENU_ITEM_CLS,
                  isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                )}
              >
                <RefreshCw size={14} />
                {t('update.check')}
              </button>
            )}
            <button
              onClick={() => { setMenuOpen(false); setAboutOpen(true); }}
              className={cn(
                MENU_ITEM_CLS,
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              <Info size={14} />
              {t('menu.about')}
            </button>
          </div>
        )}
      </div>
      )}

      {/* editor area（三端一致：文件树是推拉式侧栏，开启时编辑区让位） */}
      <div className="flex flex-1 overflow-hidden">
        {treeOpen && isTauri && treeRootPath && (
          <FileTreeSidebar
            rootPath={treeRootPath}
            open={treeOpen}
            isDarkMode={isDarkMode}
            activeTabId={editor.activeTabId}
            tabs={editor.tabs}
            onOpenFile={(p, jump) => void file.openPathIntoTab(p, jump)}
            onOpenImage={(p) => void openImageInViewer(p)}
            onRootChange={handleTreeRootChange}
            onClose={() => setTreeOpen(false)}
            canManage={isTauri}
            askDangerConfirm={askTreeConfirm}
            onTabsRenamed={handleTreeTabsRenamed}
            onFileDeleted={handleTreeFileDeleted}
            /* 同步这一整块只在远程根上出现：手机上换回本地 SAF 目录时，
               那些计数说的是另一台设备的事，摆在本地树上只会让人以为这些文件也归它管 */
            remoteMarkers={isRemotePath(treeRootPath) ? treeMarkers : undefined}
            offlineBar={isRemotePath(treeRootPath) ? {
              offline: offline.offline,
              pending: offline.pending,
              conflicts: offline.conflicts,
              progress: offline.progress,
              onSync: () => offline.syncNow(),
              onCancel: offline.cancel,
              /* 断开时手机上没有「自动重连」这一下可点：连谁、用什么票都由「设置 · 设备互联」
                 那一页决定（免扫重连记着设备，但发起仍在手机侧），所以这里把人送到那页去 */
              onReconnect: () => setSettingsOpen(true),
            } : undefined}
            onSyncOne={p => offline.syncNow(p)}
            onDropOne={p => void offline.dropForPath(p)}
            onOpenDiff={showDiffForPath}
          />
        )}
        <div className="flex-1 flex flex-col overflow-hidden">
        {restoringSession ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
            <RefreshCw size={20} className={cn("animate-spin", isDarkMode ? "text-zinc-600" : "text-zinc-400")} />
            <p className={cn("text-sm", isDarkMode ? "text-zinc-500" : "text-zinc-400")}>{t('session.restoring')}</p>
          </div>
        ) : activeTab ? (
          <>
            {/* CSV 性能闸门提示条：超大文件默认文本视图，可手动改用网格 */}
            {isCsv && isLargeCsv && effectiveCsvView === 'text' && gateBannerClosedId !== activeTab.id && (
              <div className={cn(
                "flex items-center gap-3 px-4 py-1.5 text-xs shrink-0",
                isDarkMode ? "bg-amber-500/10 text-amber-300 border-b border-amber-500/20" : "bg-amber-50 text-amber-700 border-b border-amber-200"
              )}>
                <span className="flex-1 truncate">{t('csv.largeNotice')}</span>
                <button
                  className={cn("px-2 py-0.5 rounded-md font-medium shrink-0", isDarkMode ? "hover:bg-amber-500/20" : "hover:bg-amber-100")}
                  onClick={() => editor.setCsvState({ csvView: 'grid' })}
                >
                  {t('csv.largeOpenGrid')}
                </button>
                <button
                  className={cn("p-0.5 rounded-md shrink-0", isDarkMode ? "hover:bg-amber-500/20" : "hover:bg-amber-100")}
                  onClick={() => setGateBannerClosedId(activeTab.id)}
                  title={t('common.close')}
                >
                  <X size={13} />
                </button>
              </div>
            )}
            {/* 行容器恒定：预览槽位恒挂 key（跨视图/跨标签保活不重挂） */}
            <div className="flex flex-1 overflow-hidden">
              {/* 预览保活槽位：不可见时仅 display:none，不卸载；大纲弹窗贴预览视图右缘 */}
              {mdAliveTab && (
                <div key="md-preview-slot" className={cn("relative min-w-0 overflow-hidden", previewVisible ? "flex-1" : "hidden")}>
                  {renderMdPreview()}
                  {/* Markdown 大纲：贴预览视图右缘的毛玻璃小窗（手机无此面板）。
                      把手常驻：收起时是右移 10px 避让预览滚动条的 "<"，点击展开；
                      触屏没有那条常驻滚动条（见 index.css 的 hover/pointer 媒体查询），
                      再留 10px 就成悬空缝隙，故 pointer-coarse 下归零、紧贴视图右缘。
                      展开后面板在其左、把手变 ">"。面板与把手圆角均朝左（贴右缘故右侧直角），
                      面板滚动条用全局 heid-scroll 细样式。容器 pointer-events-none 穿透，
                      仅把手/面板可点，收起时透明留白不挡预览滚动条拖拽。
                      高度自适应内容，上限为视图高度减上下各 40px（容器 top/bottom-10 定高，
                      面板 max-h-full 才能生效），超出即面板内滚动；展开/收起带过渡动画。
                      收起态面板用 border-0 而非 border-transparent：border-box 下 w-0 的
                      盒子最小宽度就是左右边框那 2px，会把把手从右缘顶开 2px */}
                  {isMarkdown && !isPhone && previewVisible && (
                    <div className="pointer-events-none absolute bottom-10 right-0 top-10 z-30 flex justify-end" data-testid="md-outline-pop">
                      <div className="flex h-full items-center">
                        <button
                          className={cn(
                            'pointer-events-auto flex h-11 w-5 shrink-0 items-center justify-center border shadow-md backdrop-blur-md transition-all duration-200 ease-out',
                            outlineOpen ? 'rounded-l-lg' : 'mr-[10px] rounded-l-lg border-r-0 pointer-coarse:mr-0',
                            isDarkMode
                              ? 'border-zinc-700/70 bg-zinc-800/70 text-zinc-400 hover:text-zinc-200'
                              : 'border-zinc-200/80 bg-white/70 text-zinc-500 hover:text-zinc-700',
                          )}
                          title={outlineOpen ? t('md.outlineCollapse') : t('md.outlineExpand')}
                          onClick={() => setOutlineOpen(o => !o)}
                        >
                          {outlineOpen ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
                        </button>
                        <div
                          className={cn(
                            'pointer-events-auto max-h-full overflow-y-auto overscroll-contain heid-scroll border shadow-xl backdrop-blur-md transition-all duration-200 ease-out',
                            outlineOpen
                              ? (isDarkMode ? 'w-60 rounded-l-xl border-zinc-700/70 bg-zinc-800/70 opacity-100' : 'w-60 rounded-l-xl border-zinc-200/80 bg-white/70 opacity-100')
                              : 'w-0 border-0 opacity-0',
                          )}
                        >
                          <MarkdownOutlineLive
                            enabled={outlineOpen}
                            getScroller={getPreviewScroller}
                            version={mdAliveTab?.content ?? ''}
                            headings={mdOutline}
                            isDarkMode={isDarkMode}
                            onJump={handleOutlineJump}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {isLargePreview ? (
                /* 大文件只读分块预览：主区域整块让给 viewer（无编辑器/网格概念） */
                <div className="flex-1 min-w-0 overflow-hidden">
                  <LargeFileViewer
                    key={activeTab.id}
                    path={activeTab.path!}
                    name={activeTab.title}
                    isDarkMode={isDarkMode}
                    onExtract={handleExtractFromLarge}
                  />
                </div>
              ) : isMarkdown && effectiveView === 'split' ? (
                <>
                  <div className={cn("w-px shrink-0", isDarkMode ? "bg-zinc-700" : "bg-zinc-200")} />
                  <div className="flex-1 min-w-0 overflow-hidden">
                    {renderEditor()}
                  </div>
                </>
              ) : !previewVisible ? (
                csvGridActive ? (
                  <div className="flex-1 min-w-0 overflow-hidden">
                    {renderCsvGrid()}
                  </div>
                ) : jsonTreeActive ? (
                  <div className="flex-1 min-w-0 overflow-hidden">
                    {renderJsonTree()}
                  </div>
                ) : jsonSplitActive ? (
                  /* JSON/YAML 分屏：左结构树 + 右源码（树浏览与编辑同屏） */
                  <>
                    <div className="flex-1 min-w-0 overflow-hidden">
                      {renderJsonTree()}
                    </div>
                    <div className={cn("w-px shrink-0", isDarkMode ? "bg-zinc-700" : "bg-zinc-200")} />
                    <div className="flex-1 min-w-0 overflow-hidden">
                      {renderEditor()}
                    </div>
                  </>
                ) : isSvgTab ? (
                  <SvgWorkbench
                    content={activeTab.content}
                    isDarkMode={isDarkMode}
                    stacked={isPhone}
                    svgEdit={!!activeTab.svgEdit}
                    onToggleEdit={() => editor.setSvgEdit(!activeTab.svgEdit)}
                    onContentChange={(v) => editor.updateTabContent(activeTab.id, v)}
                    exportBase={activeTab.title}
                  >
                    {renderEditor()}
                  </SvgWorkbench>
                ) : (
                  <div className="flex-1 min-w-0 overflow-hidden">
                    {renderEditor()}
                  </div>
                )
              ) : null}
            </div>

            {/* bottom status bar（手机端隐藏）：文件信息 + 光标位置 + 编码/换行符 + 还原 */}
            {!isPhone && (<div className={cn(
              "heid-statusbar border-t flex items-center px-4 gap-2 text-[11px] shrink-0 relative",
              isDarkMode ? "border-zinc-700 bg-zinc-800 text-zinc-500" : "border-zinc-200 bg-zinc-100 text-zinc-500"
            )}
            style={{
              height: `calc(${IS_TOUCH_PRIMARY ? '3rem' : '1.5rem'} + var(--heid-safe-bottom, 0px))`,
              paddingBottom: 'var(--heid-safe-bottom, 0px)',
            }}>
              {/* 日志那张没有路径，但它不是"有一份没存下来"：那是只读的现场，内容跟着连接自己长。
                  所以这一格说的是它**是什么**（蓝色的「实时」），而不是它缺什么 */}
              <span
                className={cn('truncate', activeTab.linkLog && (isDarkMode ? 'text-[#A3B3FF]' : 'text-blue-600'))}
                title={activeTab.linkLog ? t('link.logLiveTip') : (activeTab.path || t('status.unsavedPath'))}
              >
                {activeTab.linkLog ? t('link.logLive') : (activeTab.path || t('status.unsavedPath'))}
              </span>
              <span className="shrink-0 opacity-50">|</span>
              <span className="shrink-0">{LANGUAGE_LABELS[activeTab.language] || activeTab.language}</span>
              {isLargePreview && (
                <span className="shrink-0 text-amber-500 font-medium" title={t('large.extractTip')}>{t('large.readonlyChip')}</span>
              )}
              {activeTab.binary && (
                <span className="shrink-0 text-orange-400 font-medium" title={t('status.binaryTip')}>{t('status.binary')}</span>
              )}
              {!activeTab.binary && activeTab.large && (
                <span className="shrink-0" title={t('status.largeTip')}>{t('status.large')}</span>
              )}
              {!activeTab.binary && activeTab.content.length > LARGE_HISTORY_CHARS && (
                <span className="shrink-0" title={t('status.historyReducedTip')}>{t('status.historyReduced')}</span>
              )}
              {/* 大文件预览标签：大小/行数/字数在编辑器内存模型之外（viewer 工具栏展示），状态栏不显示 */}
              {!isLargePreview && (<>
                <span className="shrink-0 opacity-50">|</span>
                <span className="shrink-0">{formatFileSize(activeTab.content)}</span>
                <span className="shrink-0 opacity-50">|</span>
                <span className="shrink-0">{t('status.lines', { n: activeTab.content.split('\n').length })}</span>
              </>)}
              {csvGridActive && (
                <>
                  <span className="shrink-0 opacity-50">|</span>
                  <span className="shrink-0 tabular-nums">{t('csv.shape', { rows: csvShape.rows, cols: csvShape.cols })}</span>
                  {csvShape.visible < csvShape.rows && (
                    <span
                      className="shrink-0 tabular-nums text-blue-400 font-medium"
                      title={t('csv.sortFilterLockTip')}
                    >
                      {t('csv.filteredShape', { shown: csvShape.visible, total: csvShape.rows })}
                    </span>
                  )}
                  <span className="shrink-0 opacity-50">|</span>
                  <span className="shrink-0">{t('csv.delimiter')} {delimiterLabel(csvDelimiter)}</span>
                </>
              )}
              {!isLargePreview && (<>
                <span className="shrink-0 opacity-50">|</span>
                <span className="shrink-0 tabular-nums">
                  {t('status.charCount', { n: wordCountInfo.chars })} · {t('status.wordCount', { n: wordCountInfo.words })}
                </span>
              </>)}
              {/* 行列位置：仅编辑器可见时显示（预览态无光标概念） */}
              {editorVisible && (
                <>
                  <span className="shrink-0 opacity-50">|</span>
                  <span className="shrink-0 tabular-nums" title={t('status.cursorTip')}>
                    {t('status.cursor', { line: cursorInfo.line, col: cursorInfo.col })}
                    {cursorInfo.selChars > 0 && t('status.selected', { n: cursorInfo.selChars })}
                  </span>
                </>
              )}
              {activeTab.isDirty && <span className="shrink-0 text-amber-500 font-medium">{t('status.unsavedPath')}</span>}
              <div className="flex-1" />
              {/* 「手机可访问」常驻标记：关掉设置窗口之后，这扇门还开着这件事得有个地方说 */}
              <LinkShareChip dark={isDarkMode} />

              {/* 换行符菜单（大文件预览无编辑/保存概念，隐藏） */}
              {!isLargePreview && (
              <button
                onClick={() => setStatusMenu(m => m === 'eol' ? null : 'eol')}
                className={cn(
                  "rounded font-medium transition-colors flex items-center gap-1 shrink-0",
                  IS_TOUCH_PRIMARY ? "min-h-[48px] min-w-[48px] justify-center px-3 text-xs" : "px-2 py-0.5 text-[10px]",
                  isDarkMode ? "hover:bg-zinc-700 text-zinc-300" : "hover:bg-zinc-200 text-zinc-600"
                )}
                title={t('status.eol')}
              >
                {EOL_LABELS[activeTab.eol]}
              </button>
              )}
              {/* 编码菜单（同上隐藏：编码探测在 Rust probe 侧完成） */}
              {!isLargePreview && (
              <button
                onClick={() => setStatusMenu(m => m === 'encoding-root' ? null : 'encoding-root')}
                className={cn(
                  "rounded font-medium transition-colors flex items-center gap-1 shrink-0",
                  IS_TOUCH_PRIMARY ? "min-h-[48px] min-w-[48px] justify-center px-3 text-xs" : "px-2 py-0.5 text-[10px]",
                  isDarkMode ? "hover:bg-zinc-700 text-zinc-300" : "hover:bg-zinc-200 text-zinc-600"
                )}
                title={t('status.encoding')}
              >
                {encodingLabel(activeTab.encoding)}
                {activeTab.bom && ' BOM'}
              </button>
              )}
              {!activeTab.readOnly && (
                <button
                  onClick={file.handleRevert}
                  disabled={!activeTab.isDirty}
                  className={cn(
                    "rounded font-medium transition-colors flex items-center gap-1 disabled:opacity-40 shrink-0",
                    IS_TOUCH_PRIMARY ? "min-h-[48px] min-w-[48px] justify-center px-3 text-xs" : "px-2 py-0.5 text-[10px]",
                    isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
                  )}
                  title={t('status.revertTip')}
                >
                  <RotateCcw size={IS_TOUCH_PRIMARY ? 13 : 10} /> {t('status.revert')}
                </button>
              )}

              {/* 状态栏弹出菜单（编码 / 换行符，与手机精简条共用） */}
              {statusMenuPanel}
            </div>)}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6">
            <img
              src={isDarkMode ? heidIconLight : heidIconDark} /* 资源名按图标自身配色命名：dark=深色底图标（适合浅色界面），故深色主题用 light */
              alt="H.I.D.E"
              className="w-20 h-20 drop-shadow-md mb-4"
            />
            <h3 className="text-lg font-medium mb-1">H.I.D.E</h3>
            <p className="text-sm text-zinc-500 max-w-sm text-center mb-4">
              {t('empty.hint')}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={file.handleOpenFile}
                className={cn(
                  "px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors",
                  isDarkMode ? "bg-zinc-700 hover:bg-zinc-600 text-zinc-200" : "bg-zinc-200 hover:bg-zinc-300 text-zinc-700"
                )}
              >
                <FolderOpen size={16} /> {t('menu.openFile')}
              </button>
              <button
                onClick={file.handleNewFile}
                className={cn(
                  "px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors",
                  isDarkMode ? "bg-zinc-800 hover:bg-zinc-700 text-zinc-300" : "bg-white hover:bg-zinc-50 text-zinc-600 border border-zinc-200"
                )}
              >
                <Plus size={16} /> {t('menu.newFile')}
              </button>
            </div>

            {/* 最近打开（最多 5 条，悬浮显示完整路径） */}
            {file.recentFiles.length > 0 && (
              <div className="mt-7 w-full max-w-md flex flex-col items-center">
                <span className={cn(
                  "text-[10px] font-semibold tracking-wider uppercase mb-2",
                  isDarkMode ? "text-zinc-500" : "text-zinc-400"
                )}>
                  {t('menu.recent')}
                </span>
                <div className="w-full flex flex-col gap-0.5">
                  {file.recentFiles.slice(0, 5).map(f => (
                    <button
                      key={f.path}
                      onClick={() => void file.openPathIntoTab(f.path)}
                      className={cn(
                        "w-full px-3 py-1.5 rounded-md text-xs flex items-center gap-2 transition-colors min-w-0",
                        isDarkMode ? "hover:bg-zinc-800 text-zinc-400" : "hover:bg-zinc-200/70 text-zinc-500"
                      )}
                      title={f.path}
                    >
                      <FileText size={13} className="shrink-0 opacity-60" />
                      <span className="truncate">{f.name}</span>
                      <span className={cn(
                        "ml-auto shrink-0 max-w-[45%] truncate text-[10px] hidden sm:inline",
                        isDarkMode ? "text-zinc-600" : "text-zinc-400"
                      )}>
                        {f.path}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Diff 时间线弹窗（外部修改 / 软件内编辑） */}
        {diffModalOpen && (
          <DiffModal
            externalTimelines={diff.diffTimelines}
            internalTimelines={diff.internalDiffTimelines}
            isDarkMode={isDarkMode}
            focusPath={activeTab?.path ?? null}
            maxEntries={diff.maxDiffEntries}
            onChangeMaxEntries={(n) => diff.setMaxDiffEntries(clampDiffEntries(n))}
            batchWindow={diff.coalesceWindow}
            onChangeBatchWindow={(w) => diff.setCoalesceWindow(normalizeCoalesceWindow(w))}
            externalWatch={isTauri && !IS_ANDROID_APP}
            asPage={isPhone}
            onClose={() => setDiffModalOpen(false)}
            onAccept={(kind, path, id) => (kind === 'external' ? diff.handleAcceptDiff(path, id) : diff.handleAcceptInternalDiff(path, id))}
            onAcceptAll={(kind) => (kind === 'external' ? diff.handleAcceptAllExternal() : diff.handleAcceptAllInternal())}
            onRevert={(kind, path, id) => (kind === 'external' ? void handleRevertDiff(path, id) : handleRevertInternalDiff(path, id))}
          />
        )}

        {/* 手机端「电脑上正打开的文件」：唯一一份挂在 App，扫码连上后自动落到这一屏，
            「设备互联」那一屏里那颗钮开的也是它。组件自己 portal 到 body（见其文件头） */}
        {remoteTabsOpen && (
          <RemoteTabsSheet
            dark={isDarkMode}
            onClose={closeRemoteTabs}
            onOpen={openRemoteFile}
            onBrowse={openRemoteTree}
          />
        )}

        {/* 手机端「设备互联」整屏：顶栏那颗连着时的状态钮与「更多」菜单里那一行都开它。
            桌面/平板不开这一屏 —— 那边的一级入口是菜单栏按钮的浮层。
            里面的「互联日志」那一行进的是编辑器标签页（`openLinkLog`），不另开一层 */}
        {deviceLinkOpen && (
          <DeviceLinkPage
            dark={isDarkMode}
            onClose={closeDeviceLink}
            offline={linkOffline}
            onBrowseRemote={openRemoteTree}
            onShowRemoteTabs={showRemoteTabs}
            onShowLog={openLinkLog}
            onHandoff={beginHandoff}
            onScan={linkOffline ? () => setScanOpen(true) : undefined}
          />
        )}

        {/* 设置：手机端整页，平板/桌面居中弹窗。「设备互联」不在这里了（2026-09-28 剥离成整屏） */}
        {settingsOpen && (
          <SettingsDialog
            isDarkMode={isDarkMode}
            settings={settings}
            onChange={setSettings}
            onClose={() => setSettingsOpen(false)}
            asPage={isPhone}
            onManageTemplates={() => { setTemplateManagerFrom('settings'); setSettingsOpen(false); setTemplateManagerOpen(true); }}
          />
        )}

        {/* 快捷键帮助弹窗 */}
        {shortcutsOpen && (
          <ShortcutHelpDialog
            isDarkMode={isDarkMode}
            onClose={() => setShortcutsOpen(false)}
          />
        )}

        {/* 关于弹窗（背景毛玻璃） */}
        {aboutOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center">
            <div
              className="absolute inset-0 bg-zinc-950/30 backdrop-blur-md"
              onClick={() => setAboutOpen(false)}
            />
            <div className={cn(
              "relative w-80 rounded-2xl border shadow-2xl p-6 flex flex-col items-center text-center pointer-coarse:w-[min(26rem,90vw)] pointer-coarse:p-7",
              "max-h-[calc(100vh-1.5rem)] overflow-y-auto",
              isDarkMode ? "border-zinc-700 bg-zinc-800/95 text-zinc-100" : "border-zinc-200 bg-white/95 text-zinc-800"
            )}>
              <button
                onClick={() => setAboutOpen(false)}
                className={cn(
                  "absolute top-3 right-3 p-1 rounded-md transition-colors flex items-center justify-center pointer-coarse:h-12 pointer-coarse:w-12 pointer-coarse:top-1.5 pointer-coarse:right-1.5",
                  isDarkMode ? "hover:bg-zinc-700 text-zinc-400" : "hover:bg-zinc-200 text-zinc-500"
                )}
                title={t('common.close')}
              >
                <X size={14} />
              </button>
              <img
                src={isDarkMode ? heidIconLight : heidIconDark} /* 资源名按图标自身配色命名：dark=深色底图标（适合浅色界面），故深色主题用 light */
                alt="H.I.D.E"
                className="w-20 h-20 drop-shadow-md pointer-coarse:w-24 pointer-coarse:h-24"
              />
              <h2 className="mt-4 text-lg font-bold tracking-widest">H.I.D.E</h2>
              <p className="mt-1 text-[11px] text-zinc-500 tracking-wide pointer-coarse:text-sm">
                Highlighting Intelligent Document Editor
              </p>
              <div className={cn(
                "mt-3 px-2.5 py-0.5 rounded-full text-[10px] font-medium border pointer-coarse:text-xs pointer-coarse:px-3 pointer-coarse:py-1",
                isDarkMode ? "border-zinc-600 text-zinc-400" : "border-zinc-300 text-zinc-500"
              )}>
                {t('about.version', { v: appVersion })}
              </div>
              <p className={cn(
                "mt-4 text-xs leading-relaxed pointer-coarse:text-sm",
                isDarkMode ? "text-zinc-400" : "text-zinc-500"
              )}>
                {t('about.desc')}
              </p>
              {/* 更新检查（仅 Tauri：桌面安装更新 / 安卓跳转下载页） */}
              {isTauri && (
                <div className="mt-3 flex flex-col items-center gap-1.5 pointer-coarse:gap-2.5">
                  {updater.phase === 'checking' && (
                    <span className="text-[10px] text-zinc-500 pointer-coarse:text-xs">{t('update.checking')}</span>
                  )}
                  {updater.phase === 'upToDate' && (
                    <span className="text-[10px] text-emerald-500 pointer-coarse:text-xs">{t('update.upToDate')}</span>
                  )}
                  {updater.phase === 'error' && (
                    <span
                      className="text-[10px] text-red-400 truncate max-w-[15rem] pointer-coarse:text-xs"
                      title={updater.errorKind === 'unreachable' ? undefined : (updater.errorMessage ?? '')}
                    >
                      {updater.errorKind === 'unreachable'
                        ? t('update.errUnreachable')
                        : t('update.errGeneric', { msg: updater.errorMessage ?? '' })}
                    </span>
                  )}
                  {/* 后台自动检查没通：不弹窗打扰，但要在「关于」留痕并给一条不依赖代理的出路
                      （更新源全不可达时用户会一直停在旧版而毫不知情） */}
                  {updater.autoCheckFailed && updater.phase === 'idle' && (
                    <div className="flex flex-col items-center gap-1 pointer-coarse:gap-2">
                      <span className="text-[10px] text-amber-500 pointer-coarse:text-xs">
                        {t(updater.errorKind === 'unreachable' ? 'update.autoFailedUnreachable' : 'update.autoFailed')}
                      </span>
                      <button
                        onClick={() => {
                          void writeClipboardText(updater.downloadPage)
                            .then(() => setDownloadLinkCopied(true))
                            .catch(() => { /* 剪贴板被系统拒绝：按钮保持原样，用户仍可手动选中地址 */ });
                        }}
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors pointer-coarse:text-sm pointer-coarse:px-4 pointer-coarse:min-h-[48px]",
                          isDarkMode ? "border-zinc-600 text-zinc-400 hover:bg-zinc-700" : "border-zinc-300 text-zinc-500 hover:bg-zinc-100"
                        )}
                      >
                        {downloadLinkCopied ? t('update.copied') : t('update.copyLink')}
                      </button>
                    </div>
                  )}
                  {updater.phase === 'downloading' && (
                    <span className="text-[10px] text-zinc-500 pointer-coarse:text-xs">{t('update.downloading')}</span>
                  )}
                  {/* 有可用更新就在弹窗里直接给按钮，不区分手动还是自动检查：
                      启动时自动发现的新版本若被「忽略此版本」压掉，旧版这里只在手动检查后才出现按钮，
                      于是既不弹卡片也没有任何地方能装——打开「关于」本身就该是能操作的一屏 */}
                  {updater.phase === 'available' && (
                    <button
                      onClick={() => { IS_ANDROID_APP ? updater.goDownload() : void updater.install(); }}
                      className="px-3 py-1 rounded-md text-[10px] font-medium text-white transition-colors bg-blue-600 hover:bg-blue-500 pointer-coarse:text-sm pointer-coarse:px-4 pointer-coarse:min-h-[48px] pointer-coarse:py-2"
                    >
                      {t('update.newVersion', { v: updater.latestVersion ?? '' })} ·
                      {IS_ANDROID_APP ? t('update.goDownload') : t('update.installNow')}
                    </button>
                  )}
                  {/* 被忽略的那个版本还比当前版本新：把这行静默说破，并给一键反悔——
                      清掉记录后立刻重新检查，此后每次启动会照常弹更新卡片。
                      （v1.5.3 点了「忽略此版本」之后客户端再没提示过，就是这么静默下来的） */}
                  {ignoredAhead && updater.phase !== 'downloading' && updater.phase !== 'installed' && (
                    <div className="flex flex-col items-center gap-1 pointer-coarse:gap-2">
                      <span className="text-[10px] text-amber-500 pointer-coarse:text-xs">
                        {t('update.ignoredNote', { v: `v${ignoredAhead}` })}
                      </span>
                      <button
                        onClick={() => { clearIgnoredVersion(); setIgnoredAhead(null); updater.checkManually(); }}
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors pointer-coarse:text-sm pointer-coarse:px-4 pointer-coarse:min-h-[48px]",
                          isDarkMode ? "border-zinc-600 text-zinc-400 hover:bg-zinc-700" : "border-zinc-300 text-zinc-500 hover:bg-zinc-100"
                        )}
                      >
                        {t('update.unignore')}
                      </button>
                    </div>
                  )}
                  {(updater.phase === 'idle' || updater.phase === 'error' || updater.phase === 'upToDate') && (
                    <button
                      onClick={updater.checkManually}
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors flex items-center gap-1 pointer-coarse:text-sm pointer-coarse:px-4 pointer-coarse:min-h-[48px] pointer-coarse:gap-2",
                        isDarkMode ? "border-zinc-600 text-zinc-400 hover:bg-zinc-700" : "border-zinc-300 text-zinc-500 hover:bg-zinc-100"
                      )}
                    >
                      <RefreshCw size={10} className="pointer-coarse:w-3.5 pointer-coarse:h-3.5" />
                      {t('update.check')}
                    </button>
                  )}
                  {/* 更新文档：主按钮打开最新一份（更新重启后自动打开的同一份）；
                      有过往版本时出现折叠按钮，展开后逐份查看 */}
                  {latestNotes && (
                    <>
                      {/* 折叠按钮绝对定位悬浮于按钮右侧，不占布局宽度——保证上下两行按钮共用居中轴线、图标对齐 */}
                      <div className="relative">
                        <button
                          onClick={() => { setAboutOpen(false); openReleaseNotesTab(latestNotes); }}
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors flex items-center gap-1 pointer-coarse:text-sm pointer-coarse:px-4 pointer-coarse:min-h-[48px] pointer-coarse:gap-2",
                            isDarkMode ? "border-zinc-600 text-zinc-400 hover:bg-zinc-700" : "border-zinc-300 text-zinc-500 hover:bg-zinc-100"
                          )}
                        >
                          <FileText size={10} className="pointer-coarse:w-3.5 pointer-coarse:h-3.5" />
                          {t('update.viewNotes')}
                        </button>
                        {pastNotes.length > 0 && (
                          <button
                            onClick={() => setPastNotesOpen(open => !open)}
                            aria-expanded={pastNotesOpen}
                            title={t('update.pastNotes')}
                            className={cn(
                              "absolute left-full top-1/2 -translate-y-1/2 ml-2 p-1 rounded-md transition-colors pointer-coarse:p-2.5 pointer-coarse:ml-3",
                              isDarkMode ? "text-zinc-500 hover:bg-zinc-700 hover:text-zinc-300" : "text-zinc-400 hover:bg-zinc-200 hover:text-zinc-600"
                            )}
                          >
                            <ChevronDown size={11} className={cn("transition-transform", pastNotesOpen && "rotate-180")} />
                          </button>
                        )}
                      </div>
                      {pastNotesOpen && pastNotes.length > 0 && (
                        <div className={cn(
                          "w-full mt-0.5 py-1 rounded-lg border max-h-28 overflow-y-auto flex flex-col",
                          isDarkMode ? "border-zinc-700/70" : "border-zinc-200/80"
                        )}>
                          {pastNotes.map(entry => (
                            <button
                              key={entry.version}
                              onClick={() => { setAboutOpen(false); openReleaseNotesTab(entry); }}
                              className={cn(
                                "mx-1 px-2 py-1 rounded-md text-[10px] font-medium text-left transition-colors flex items-center gap-1.5",
                                isDarkMode ? "text-zinc-400 hover:bg-zinc-700/70" : "text-zinc-500 hover:bg-zinc-100"
                              )}
                            >
                              <FileText size={9} className="shrink-0 opacity-60" />
                              <span className="truncate">{t('update.releaseNotes')} v{entry.version}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              {/* 获取另一版：桌面 ↔ 安卓互相引流（v1.5 设备互联的「扫码连接」将来长在同一块位置） */}
              <OtherPlatformPanel
                version={updater.latestVersion ?? appVersion}
                downloadPage={updater.downloadPage}
                isDarkMode={isDarkMode}
              />
              <div className={cn(
                "mt-4 pt-3 w-full text-[10px] border-t",
                isDarkMode ? "border-zinc-700 text-zinc-500" : "border-zinc-200 text-zinc-400"
              )}>
                © 2026 H.I.D.E
              </div>
            </div>
          </div>
        )}
      </div>
      </div>

      {/* 网址导入弹窗 */}
      {urlImportOpen && (
        <UrlImportModal
          isDarkMode={isDarkMode}
          onImported={handleUrlImported}
          onClose={() => setUrlImportOpen(false)}
        />
      )}

      {templatePickerOpen && (
        <TemplatePickerDialog
          isDarkMode={isDarkMode}
          templates={settings.templates}
          onCreate={handleCreateFromTemplate}
          onManage={() => { setTemplateManagerFrom('picker'); setTemplatePickerOpen(false); setTemplateManagerOpen(true); }}
          onClose={() => setTemplatePickerOpen(false)}
        />
      )}

      {templateManagerOpen && (
        <TemplateManagerDialog
          isDarkMode={isDarkMode}
          templates={settings.templates}
          onChange={next => setSettings({ ...settings, templates: next })}
          onClose={() => setTemplateManagerOpen(false)}
          onBack={() => {
            setTemplateManagerOpen(false);
            if (templateManagerFrom === 'picker') setTemplatePickerOpen(true); else setSettingsOpen(true);
          }}
        />
      )}

      {/* 标签栏右键菜单 */}
      {tabMenu && (
        <div
          ref={tabMenuRef}
          className={cn(
            "fixed z-[95] w-44 rounded-xl border shadow-xl backdrop-blur-md py-1 flex flex-col",
            isDarkMode ? "border-zinc-700/70 bg-zinc-800/70" : "border-zinc-200/80 bg-white/70"
          )}
          style={{
            left: Math.max(4, Math.min(tabMenu.x, window.innerWidth - 190)),
            top: Math.max(4, Math.min(tabMenu.y, window.innerHeight - 130)),
          }}
        >
          {([
            { icon: <Plus size={13} />, label: t('tabs.new'), action: () => file.handleNewFile(), disabled: false },
            /* 拖拽之外的「移到新窗口」入口（拖出唯一标签等价关窗，故单标签时置灰） */
            ...(canMultiWindow ? [{
              icon: <AppWindow size={13} />,
              label: t('tabs.moveToNewWindow'),
              action: () => { if (tabMenu?.tabId) void startTransfer(tabMenu.tabId, makeDragId()); },
              /* 日志那张不给拖出去：另一个窗口没有这份环，拖过去只是一份不再长的死副本 */
              disabled: !tabMenu.tabId || editor.tabs.length <= 1
                || editor.tabs.some(x => x.id === tabMenu.tabId && x.linkLog),
            }] : []),
            { icon: <X size={13} />, label: t('tabs.closeOthers'), action: () => void file.closeOtherTabs(tabMenu.tabId!), disabled: !tabMenu.tabId || editor.tabs.length <= 1 },
            { icon: <Trash2 size={13} />, label: t('tabs.closeAll'), action: () => void file.closeAllTabs(), disabled: editor.tabs.length === 0 },
          ]).map(({ icon, label, action, disabled }) => (
            <button
              key={label}
              onClick={() => { setTabMenu(null); action(); }}
              disabled={disabled}
              className={cn(
                MENU_ITEM_CLS, "disabled:opacity-40 disabled:pointer-events-none",
                isDarkMode ? "hover:bg-zinc-600/70 text-zinc-200" : "hover:bg-zinc-200/70 text-zinc-700"
              )}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      )}

      {/* 手机端底部工具栏（拇指区，取代键盘快捷键） */}
      {isPhone && activeTab && (
        <>
        {/* 精简状态栏：语言 · 编码 · 换行符 · 行:列（编码/换行可点，弹层与桌面共用） */}
        <StatusStrip
          isDarkMode={isDarkMode}
          languageLabel={LANGUAGE_LABELS[activeTab.language] || activeTab.language}
          encodingLabel={encodingLabel(activeTab.encoding) + (activeTab.bom ? ' BOM' : '')}
          eolLabel={EOL_LABELS[activeTab.eol]}
          cursorLabel={t('status.cursor', { line: cursorInfo.line, col: cursorInfo.col }) + (cursorInfo.selChars > 0 ? t('status.selected', { n: cursorInfo.selChars }) : '')}
          onEncoding={() => setStatusMenu(m => m === 'encoding-root' ? null : 'encoding-root')}
          onEol={() => setStatusMenu(m => m === 'eol' ? null : 'eol')}
          menuSlot={statusMenuPanel}
        />
        <BottomToolbar
          isDarkMode={isDarkMode}
          isDirty={activeTab.isDirty}
          canUndo={editor.canUndo}
          canRedo={editor.canRedo}
          saving={file.saving}
          onOpen={file.handleOpenFile}
          onSave={file.handleSave}
          onUndo={editor.handleUndo}
          onRedo={editor.handleRedo}
          onFind={() => openFind(false, false)}
        />
        </>
      )}

      {/* 移动端标签页抽屉 */}
      <TabSheet
        open={tabSheetOpen}
        isDarkMode={isDarkMode}
        onClose={() => setTabSheetOpen(false)}
        tabs={editor.tabs}
        activeTabId={editor.activeTabId}
        onSelect={editor.setActiveTabId}
        onCloseTab={(id) => { void file.closeTab(id); }}
        onNew={file.handleNewFile}
      />

      {/* 更新提示已改为左下角通用通知卡片（useUpdateNotifications 编排），
          手动检查的结果仍在「关于」弹窗内展示 */}

      {/* 丢弃确认弹窗（退出应用 / 关闭脏标签共用，自绘以统一三端视觉） */}
      {pendingDiscard && (
        <ConfirmDialog
          title={pendingDiscard.title ?? t('confirm.unsavedTitle')}
          message={pendingDiscard.message}
          isDarkMode={isDarkMode}
          confirmText={pendingDiscard.confirmText}
          danger
          extraAction={pendingDiscard.saveText
            ? { text: pendingDiscard.saveText, onAction: () => pendingDiscard.resolve('save') }
            : undefined}
          onConfirm={() => pendingDiscard.resolve('discard')}
          onCancel={() => pendingDiscard.resolve('cancel')}
        />
      )}

      {/* 保存文件名与目的地确认抽屉（安卓另存为/首次保存；EMUI 系统框会强补 .txt，先问真名，
          连着电脑时同一层里还能选「存到电脑」并进它的文件夹树） */}
      {pendingSaveName && (
        <SaveNameSheet
          defaultName={pendingSaveName.defaultName}
          occupied={pendingSaveName.occupied}
          isDarkMode={isDarkMode}
          onResolve={pendingSaveName.resolve}
        />
      )}

      {/* 应用内警示弹窗（替代原生 alert，毛玻璃单按钮） */}
      {alertState && (
        <AlertDialog
          title={t('alert.title')}
          message={alertState.message}
          isDarkMode={isDarkMode}
          onClose={closeAlert}
        />
      )}

      {/* 通用通知卡片（左下角；窄屏移到顶部避让拇指工具栏） */}
      <NotificationStack isDarkMode={isDarkMode} />

      {/* 更新文档不再用弹窗：以只读标签页（预览视图）呈现，见 openReleaseNotesTab */}

      {/* 通用图片查看器（文件树点击图片文件；z 层高于弹窗） */}
      {imageViewer && (
        <ImageViewer
          src={imageViewer.src}
          alt={imageViewer.name}
          isDarkMode={isDarkMode}
          onClose={() => setImageViewer(null)}
        />
      )}
    </div>
    </I18nProvider>
  );
}

/* 脏标签放弃时清除草稿（从 lib/drafts 转引，保持调用点简短） */
function deleteDraftFor(tab: { path: string | null; title: string; readOnly: boolean }): void {
  deleteDraft(draftKeyForTab(tab));
}
