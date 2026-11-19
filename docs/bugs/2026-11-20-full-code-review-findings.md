# 2026-11-20 全方位代码审查发现清单

> 方式：6 个子代理按域并行审查（Rust 后端 / 编辑器核心 / Markdown 管线 / 安全专项 / UI 组件 / 构建工程化），
> 共 ~50 条发现；**所有 P0/P1 均已由主会话亲自读代码复核确认**，无一误报。
> 总体结论：架构质量高于同类项目平均，问题集中在边界条件与竞态，非结构性缺陷。
> 本文是修复排期的工作清单；每条修完建议打勾并附提交号。

## P0 — 必现问题（3 条）

- [ ] **打开已打开的脏文件被磁盘内容静默覆盖** — `src/hooks/useFileActions.ts:160-163`
  openPathIntoTab 对已存在标签无条件重读磁盘并置 isDirty:false。文件树/最近列表/搜索结果再点同一文件即丢编辑。
  同函数 jump 分支（154-158）与 openPathFromExternal（198-207）都有脏保护，唯独主路径漏了。
  修复：existing 命中且 isDirty 时只聚焦不重载（或走确认）。

- [ ] **HexViewer 打开任何二进制文件首屏整屏空白** — `src/components/HexViewer.tsx:83-84`
  sticky 行块排在 contentH 高的 spacer **之后**，流内位置在滚动区间最底端；position:sticky 要滚过流内位置才钉住。
  已用浏览器对等 DOM 实测确认。修复：sticky 行块移到 spacer 之前。

- [ ] **LargeFileViewer 同款：≥32MB 文本打开即空白** — `src/components/LargeFileViewer.tsx:196-197`
  与 HexViewer 同一提交引入的同款顺序错误；190 行注释与实现正好相反。修复同上。

## P1 — 明确 bug / 显著影响（10 条）

- [ ] **保存竞态清脏：保存期间的新增编辑被标记已保存但从未落盘** — `src/hooks/useFileActions.ts:372-375`
  saveFileToDisk 用调用时快照写盘（348），完成回写却用完成时刻的 t.content 清脏（375）。
  await 期间打字（自动保存每 N 秒重演）进 t.content 不在写盘那份里 → 标干净后自动保存跳过、退出确认不拦。
  修复：originalContent 用实际写入的快照，isDirty 按 t.content !== savedContent 重算。

- [ ] **撤销后 800ms 内输入覆写快照栈当前槽位，破坏撤销链** — `src/lib/tabHistory.ts:65-68、77`
  undoStep 把 lastAt 刷成 now → 撤销后 800ms 内打字走合并分支覆写 stack[index]：redo 目标错位；
  撤到栈底后打字永远无法撤销。修复：recordStep 的 newStep 判定加 `h.index < h.stack.length - 1`（不在栈顶强制新步），一行改动。

- [ ] **CodeEditor extensions 以 value 为依赖，每按键全量 reconfigure** — `src/components/CodeEditor.tsx:1770-1776`
  memo 依赖 value → 每键重建扩展数组 → CM reconfigure。StateField 按实例身份保留、新实例一律 create() 重置：
  查找高亮每键被打回 Decoration.none（"随事务平移"从不生效）、补全弹窗每键被拆掉重建；也是大文档打字卡顿第一来源。
  修复：扩展拆"稳定部分 + compartment"（value 派生项只剩 lineCount/largeFile/语言），findHighlight 等实例提模块级。

- [ ] **远程 read/write 先整读文件再查上限** — `src-tauri/src/link/fsrv.rs:267-268、298`
  read 先 fs::read 全文再判 6MB；write 为算基线哈希也无尺寸预检。手机点开几 GB 文件桌面读爆内存。
  stat()（260）有预检，两条主路径漏了。修复：先 fs::metadata 取 len 超限即拒。

- [ ] **全目录搜索每命中重算行前缀字符数，长单行文件 O(n²)** — `src-tauri/src/search.rs:306-307（统计遍 414 白算）`
  每命中做 line[..start].chars().count()；统计遍回调是空操作照样算。8MB 压缩单行 JS 搜单字符 ≈ 10¹² 字符扫描，卡住数分钟不可取消。
  修复：统计遍换不算 col/len 的匹配入口；收集遍增量维护字符计数。

- [ ] **身份 Mutex 跨整个握手被独占（最长 10s），配对面板轮询冻窗口 / 可被静默连接 DoS** — `src-tauri/src/link.rs:1708-1739`
  1708 拿锁到 1739 才放；link_pair_info 轮询（identity_fp）锁同一把 Mutex，同步命令跑主线程。
  两代理交叉确认：局域网静默 TCP 连接即可反复占锁，形成无凭证 DoS。
  修复：Identity 存 Arc，握手线程 clone 后立即放锁；另加 accept 并发/每 IP 未完成握手数限制。

- [ ] **表格解析把转义竖线 `\|` 打散，单元格一次提交即损坏整表** — `src/components/MarkdownPreview.tsx:741-746`
  split('|') 先于 `\|` 还原：`| a\|b | c |` 拆 3 格而 remark 渲染 2 格；之后 serializeTableSrc 回写永久错乱，点一下回车也触发。
  修复：split 前把 `\|` 换占位符再还原，补 parse/serialize 往返恒等单测。

- [ ] **图片删除对全文做 `\n{3,}` 塌缩，破坏围栏代码块等无关内容** — `src/components/MarkdownPreview.tsx:1834-1838`
  replace 作用整篇；对照 handleMermaidDelete（1811-1825）局部收拢才是对的。修复：去掉全局 replace，删除点前后局部收拢。

- [ ] **QrScanner cancelled 死标志：关闭扫码器把全部镜头永久写入坏镜头表** — `src/components/QrScanner.tsx:626`
  cancelled 只被检查（6 处）从未置 true。开机逐颗探测期间关闭 → openLens 秒回 null 被当"成功"、waitFirstFrame 恒 false，
  所有候选镜头进 localStorage `heid-scan-cam-bad`，快路径永久失效；scoreLens 还会关闭后重开相机。
  修复：teardown 置 cancelled=true；openLens 的"被停止"与"成功"语义分离。

- [ ] **window-state 插件默认恢复 VISIBLE，在会话恢复前 show 窗口，旁路按需显示时序** — `src-tauri/src/lib.rs:168`
  Builder::default() flags 含 VISIBLE：WebView 就绪即 show()+set_focus()（React 未执行），空底色窗口先出现；
  App 的 show-after-hydration 门控在重启路径是死代码。修复：`.with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)`。

## P2 — 边界缺陷与隐患

**Rust 后端**
- [ ] `src-tauri/src/md_index.rs:531-549` strip_marks 线性递归无深度上限——高亮密集大文档栈溢出**崩溃进程**（用户内容触发，建议按 P1 优先级）
- [ ] `src-tauri/src/fsops.rs:145-159` fs_copy 跟随 symlink/junction，环状 junction 无限递归崩溃
- [ ] `src-tauri/src/link/fsrv.rs:367-373` create overwrite=true 且 base_hash 空串时跳过冲突比对盲写
- [ ] `src-tauri/src/link.rs:1146-1160、1676` PairingBusy 标志跨整条连接持有，旧连接 Drop 清掉新握手的换码保护位（改计数器）
- [ ] `src-tauri/src/link/fsrv.rs:284` + `link.rs:53` 响应帧 JSON-in-JSON 双重转义，重符号文件超 8MB 帧上限断链（出口按转义后尺寸估算）
- [ ] `src-tauri/src/md_index.rs:806-817` md_search 正则路径无界 collect，32MB 文档瞬占 ~0.5GB（改流式）
- [ ] `src-tauri/tauri.conf.json` csp:null——清洗层是唯一防线，加最小 CSP（一行配置的纵深防御）
- [ ] `src-tauri/src/link.rs:1335、1472-1496`、`link/watch.rs:313-316` [heid-fsDBG] 调试日志常驻生产输出

**编辑器核心**
- [ ] 打开重载（useFileActions.ts:160）/换编码重开（471-483）/跨窗收标签（App.tsx:401）三条路径绕过快照栈 → 首次撤销跳错快照
- [ ] `src/components/FindReplaceBar.tsx:152-156` >5M 字符文档编辑后查找匹配过期，逐项替换落错位置（replaceAll 反而正确）
- [ ] `src/App.tsx:403-406` + `src/lib/drafts.ts:30` 跨窗同路径双脏标签草稿键冲突，源窗口草稿被目标覆盖
- [ ] **内存乘数**：`tabHistory.ts:18` 降档阈值 4M vs 可编辑上限 2M——2M 字符文档撤销栈 ~800MB；`diffTimeline.ts:170-183` 时间线条目存双份全文（改存相邻 diff）
- [ ] `src/components/CodeEditor.tsx:1794、1626` 每按键另有两处 O(全文)：doc.toString()（≈4MB 分配）、value.split('\n')
- [ ] `src/components/CodeEditor.tsx:97-127、761-831` 粘性作用域条每帧从第 1 行回扫 + 25 条正则（改增量前缀）

**Markdown 管线**
- [ ] `src/components/MarkdownPreview.tsx:2518-2524` DOM 偏移（180ms 防抖）vs 实时 content 失效窗口，提交可写错位（handleApply 块级分支同型）；提交前校验切片特征
- [ ] `src/lib/imageSrc.ts:74` blob URL 缓存无淘汰，长会话内存只增（加 LRU + revokeObjectURL）
- [ ] `src-tauri/src/http.rs:133-136` 图片本地化/网址导入无 SSRF 拦截（localhost/内网/重定向均放行）
- [ ] `src/lib/markdownChunks.ts:65` 无空行超长块不可分块，大表格仍整块解析
- [ ] `src-tauri/src/http.rs:166-169` **SVG 图片本地化必然失败**（NUL 探测误杀文本格式，功能却声明支持 svg）
- [ ] `src/lib/markdownRawHtml.ts:28` clobberPrefix:'' 放开全元素 id/name 原样透传（硬化回退，现实可利用性低）

**安全**
- [ ] `src-tauri/src/link/pair.rs:349-372` 身份私钥与链路密钥 LS 明文落盘（DPAPI/Keystore 包一层）
- [ ] `src-tauri/src/lib.rs:93-115` + capabilities `**`：自写 IPC 任意路径读写删 + fs 全放行，前端一旦注入即全盘暴露（与 CSP 缺失叠加）
- [ ] `src-tauri/src/http.rs:91-120` http_get 是无内网边界的原生 CORS 旁路
- [ ] `src-tauri/src/link.rs:1562-1565` 互联服务绑 0.0.0.0 全网卡（local_ipv4() 已有，绑具体地址或校验来源网段）
- [ ] updater 镜像无反回滚：账号失陷可重放旧签名版本（应用内记住见过的最高版本号）

**UI 组件**
- [ ] `src/components/FileTreeSidebar.tsx:522、541-545、970-976` 退出跨文件搜索 scrollTop 状态残留 → 重挂后可视区空白
- [ ] `src/components/TabBar.tsx:317-345` 触屏档标签 ~34px / 关闭钮 28×28，低于自家 ≥44dp 规范（手机端 TabSheet 是对的）
- [ ] `src/components/CsvGridEditor.tsx:596-599、615-617（同型 504/721/756）` 拖拽 window 监听无卸载兜底，cursor 残留 grabbing
- [ ] `src/components/ConfirmDialog.tsx:40-46` 无焦点管理：Enter 不确认反而重触发起始动作
- [ ] `src/components/QrScanner.tsx:546` 终态（noperm/nosupport/unavail）rAF 循环不停转

**构建 / 工程化**
- [ ] `scripts/register-shell-integration.ps1:38、45-52、147-149` 仍注册 v1.5 已废弃 ProgId「H.I.D.E Document」，与 installer-hooks.nsh 迁移逻辑冲突（用户可能得到打不开的关联）；扩展清单漏 csv
- [ ] 版本号六处纯手工同步（docs/RELEASE.md:51-54），无校验脚本；漂移要到 release.yml 上传步骤才爆红
- [ ] `@types/diff@7` 配 `diff@9`、`@types/js-yaml@4` 配 `js-yaml@5`（疑似漂移：删 @types 试编译）
- [ ] `package.json:77` autoprefixer 死依赖（无 postcss 配置、无引用）
- [ ] `tsconfig.json:21` include 仅 ["src"]，vite.config.ts 不参与类型检查
- [ ] `src/App.tsx:23、57、63-65` 静态引入 ~2000 行低频弹窗（DiffModal/SettingsDialog/TemplateManagerDialog 等），随 MarkdownPreview 懒加载一并处理

## P3 — 低优先级（代表性）

- 不保存退出后快照仍含脏无路径标签 → 下次启动复活空壳标签（App.tsx:914-921、useSessionPersistence.ts:174-176）
- 浏览器 FS Access 保存失败零反馈 + fileIO.ts:493 直接改写 tab 状态对象；自动保存失败无提示
- 导出单文件 HTML 与预览两条渲染管线行为分歧（markdownHtml.ts:93 裸 remarkGfm）
- 预览查找栏防抖竞态：文档编辑后不重扫，高亮失效计数陈旧（PreviewFindBar.tsx:225）
- TabBar.tsx:172-173 遗留 TEMP-DEBUG 日志
- NotificationStack.tsx:127、mobile/StatusStrip.tsx:46-47 三处硬编码 aria-label 绕过 t()

## 修复批次建议

1. **第一批（小改动，一天内）**：3×P0 + tabHistory 一行修复 + 保存竞态 + fsrv 尺寸预检 + QrScanner cancelled + window-state flags。
2. **第二批（半天到一天）**：CodeEditor extensions 拆 compartment（配测试）、表格 `\|` 占位符、图片删除局部收拢、search 统计遍换入口、md_index 递归改迭代。
3. **第三批（架构级，按需排期）**：identity 改 Arc + 连接并发限制、CSP 最小化、撤销栈内存档位对齐 2M、SSRF 拦截、DPAPI 落盘、ps1 ProgId 统一、内存乘数两项。

> 修复纪律：每条 TDD（先失败测试再修），保持测试全绿基线；撤销相关改动注意不要回退
> 已修的"文本控件 Ctrl+Z 交还原生栈"路由（useAppShortcuts.ts isTextEditingTarget）。
