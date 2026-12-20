# TTPlayer-Next 千千静听功能补齐改造方案

> 版本基准：v0.4.0 → 目标 v0.5.0
> 对比基准：[Sonic853/TTPlayer](https://gitee.com/Sonic853/TTPlayer)（千千静听逆向复刻版，作为原版行为基准）
> 文档性质：团队实施蓝图，按阶段顺序执行，每步含涉及范围与预期结果

---

## 1. 改造背景与目标

### 1.1 背景

TTPlayer-Next v0.4.0 在架构（Rust 工作区分层）、IPC 性能工程（20Hz 事件推送优化、细粒度锁）、逐字歌词（YRC/QRC 卡拉OK）三个维度已超过原版复刻的水准。但对照 Sonic853/TTPlayer 还原的原版行为清单，存在以下系统性差距：

| 差距类别 | 具体缺失 |
|---|---|
| **系统集成层** | SMTC 系统媒体控制、任务栏缩略图播放按钮、文件关联、命令行打开、单实例保护 |
| **播放核心完整性** | 输出设备选择（当前硬编码默认设备）、音量平衡（balance）、暂停/跳转短淡入淡出、CUE 分轨支持 |
| **歌词行为细节** | 拖动歌词行调整时间轴、滚轮 500ms 微调（原版标志性交互） |
| **体验丰富度** | 示波器可视化、EQ 自定义配置持久化、播放历史、媒体库目录自动监听 |

其中"系统集成层"是现代播放器的及格线；"播放核心"是千千静听老用户的肌肉记忆。

### 1.2 改造目标

1. **P0（系统集成及格线）**：SMTC 生效（系统媒体浮窗、蓝牙耳机媒体键可用）、任务栏缩略图三按钮、双击音频文件可打开并转交给已有实例、单实例保护。
2. **P1（播放核心完整性）**：可切换输出设备且不断播、支持 CUE 分轨、左右声道平衡、暂停/seek 无爆音。
3. **P2（体验丰富度）**：歌词时间轴可调可保存、EQ profile 持久化、播放历史、媒体库自动增量更新、示波器可视化。

### 1.3 非目标（明确不做）

- **插件系统 / AddIn**：原版插件生态服务于当年格式爆炸；Symphonia 静态覆盖已够用，Rust 动态库插件成本收益比极差。
- **像素级皮肤引擎**：现有 CSS 变量主题路线更现代可维护，不回退到 .skn 位图切片方案。仅吸收"窗口透明度调节"一个点（可选）。
- **多后端音频输出**（waveOut/KS/ASIO）：cpal 已覆盖主流场景，不引入平台私有后端。

### 1.4 总体原则

1. 每阶段独立可交付、可回滚，阶段结束必须全量通过 lint + test + clippy。
2. 不引入重型新依赖；优先复用既有模式（防抖 saver、原子写、命令分组、`utils/ipc/` 契约层）。
3. 所有新增 IPC 命令在 `tt-common` 定义共享类型（payload 契约化，顺带偿还技术债）。
4. 版本走 `version.json` 单一版本源，阶段全部完成后 bump 至 0.5.0。

---

## 2. 整体改造方案

### 2.1 模块划分

改造分为四个正交模块，依赖关系为 A → B → C → D（A 的单实例/命令行是 B 中"切换设备自动恢复"等体验的前置）：

```
模块 A：系统集成层（src-tauri 新增 platform/ 子模块）
模块 B：音频核心增强（tt-core/dsp + tt-core/output + commands/player）
模块 C：歌词时间轴（tt-core/lyrics + commands/lyrics + 前端 LyricsPanel）
模块 D：数据与体验（tt-playlist / tt-library / commands/* / 前端各面板）
```

### 2.2 技术选型说明

| 事项 | 选型 | 理由与备选 |
|---|---|---|
| SMTC 系统媒体控制 | **souvlaki** crate（feature: `use_zbus` 无关，启用 windows 后端） | 一套 API 同层支持 Windows SMTC / Linux MPRIS / macOS NowPlaying，与本项目跨平台声明一致。备选：`windows` crate 直接调 WinRT（仅 Windows，工作量大，作为 souvlaki 不可用时的 fallback） |
| 任务栏缩略图按钮 | **`windows` crate**（`Win32_UI_Shell` feature，`ITaskbarList3` + `THUMBBUTTON`） | 无现成 Tauri 插件；Win32 直调约 150 行，仅 Windows 编译（`#[cfg(windows)]`）。按钮点击回调经注册的自定义窗口消息路由到播放命令 |
| 单实例 | **tauri-plugin-single-instance**（官方插件） | 零自研成本，回调中拿到第二实例的 argv，直接转交播放 |
| 文件关联 | **Tauri 2 bundle `fileAssociations` 配置 + 手动处理 argv** | Tauri 2 原生支持在 NSIS 安装时写注册表关联；无需 deep-link 插件（音频文件不是 URL scheme）。第二实例的文件路径由 single-instance 回调转交 |
| 命令行打开 | 读取 `std::env::args` + single-instance 回调的 argv，复用 `playlist_add_files` 内部逻辑 | 无新依赖 |
| 输出设备枚举/切换 | **cpal** 现有 API（`host.devices()` / `default_output_device()`），切换时重建 `AudioOutput` 并保留 `PlaybackRing` | 零新依赖；设备名持久化到音频设置 JSON |
| CUE 解析 | **自研轻量 parser**（`tt-playlist` 内新增 `cue.rs`，基于现有 `nom` 依赖） | CUE 语法极简（REM/FILE/TRACK/TITLE/INDEX），引入 `cue` crate 反而增加不匹配的数据结构转换。分轨语义遵循原版 1-based sub-track 约定 |
| 媒体库监听 | **notify** crate v6（debounced watcher） | Rust 生态事实标准；配合现有 `library_scanning` 原子标志做增量重扫 |
| 播放历史 | **JSON 持久化**（复用 `LibrarySaver` 防抖写盘模式） | 与现有 playlist/library 持久化一致；历史数据量小（capped 500 条），不值得引入 SQLite |
| 示波器可视化 | 复用 **rustfft** 管线的 PCM tap + 前端 Canvas | 在事件 payload 中附加降采样波形数组（128 点），不新增推送频率 |

### 2.3 IPC 增量一览（新增命令）

```
player:    player_set_output_device / player_get_output_devices / player_get_current_output_device
player:    balance_set / balance_get
lyrics:    lyrics_set_offset / lyrics_get_offset
eq:        eq_save_profile / eq_list_profiles / eq_load_profile / eq_delete_profile
history:   history_get_recent / history_clear
cue:       （无独立命令，playlist_add_files 自动识别 .cue 并展开分轨）
theme:     （可选）window_set_opacity
```

事件 payload 增量：`player-state-update` 增加 `scope`（可选字段，波形数组，仅可视化开启时携带）。

---

## 3. 详细改造步骤（按实施顺序）

### 阶段 0：前置修复（1 个工作日，独立提交）

> 上一轮架构分析确认的两个数据安全隐患，先行修复，为后续阶段提供稳定基线。

**步骤 0.1：播放列表原子写**
- 涉及范围：`crates/tt-playlist/src/lib.rs`（`save()` 函数）
- 做法：照搬 `crates/tt-library/src/lib.rs:342` 已有的 tmp + rename 模式（写 `.tmp` → rename 覆盖）
- 预期结果：崩溃/断电不再可能损坏 `playlists.json`；`save_then_load_roundtrip` 测试仍通过
- 验收：新增测试"写盘中断模拟"（写 .tmp 后 panic，原文件完好）

**步骤 0.2：单实例保护**
- 涉及范围：`src-tauri/Cargo.toml`（加 `tauri-plugin-single-instance`）、`src-tauri/src/lib.rs`（注册插件，须为**第一个**注册的插件）
- 预期结果：第二次启动进程立即退出，并携带 argv 转交给第一实例（本阶段仅记录日志，阶段 1 消费）
- 验收：双开测试——第二实例闪退，第一实例不受影响

### 阶段 1：系统集成层（P0，约 3~5 个工作日）

**步骤 1.1：命令行打开 + 文件关联**
- 涉及范围：
  - `src-tauri/tauri.conf.json`（`bundle.fileAssociations`：mp3/flac/wav/aac/alac/ogg/vorbis/ac3/ape/xm/m3u8）
  - `src-tauri/src/lib.rs`（启动时读 `std::env::args`；消费阶段 0 的 single-instance 回调 argv）
  - `src-tauri/src/commands/playlist.rs`（抽出 `add_paths_internal(paths, play_now)` 供命令与启动路径复用）
  - 前端：`usePlayerEvents` 无需改动（文件加入后走既有 playlist 刷新 + play）
- 预期结果：
  1. 安装后双击 mp3/flac → 启动应用并直接播放该文件；
  2. 应用已运行时双击文件 → 不开新进程，现有窗口切到该曲目并播放；
  3. 命令行 `TTPlayer-Next.exe xxx.flac xxx2.mp3` 行为同上。
- 验收：上述 3 个场景逐一手动验证；NSIS 卸载后关联被正确移除（检查注册表）

**步骤 1.2：SMTC 系统媒体控制**
- 涉及范围：
  - `src-tauri/Cargo.toml`（+ `souvlaki`，`default-features = false`，启用 windows 平台支持）
  - 新增 `src-tauri/src/platform/smtc.rs`（约 200 行）
  - `src-tauri/src/lib.rs`（setup 中初始化）
- 实现要点：
  1. **souvlaki 的 `MediaControls` 必须在专用线程创建并保持存活**（WinRT COM apartment 亲和），不能在 Tauri 主线程随手建；
  2. 注册 `on_play/on_pause/on_toggle/on_next/on_previous/on_seek` 回调 → 经 `app_handle` 调用既有 player 命令的内部函数；
  3. 事件推送线程（`lib.rs` 既有 20Hz 循环）里检测状态/位置变化，**节流**调用 `set_playback` / `set_timeline`（状态变化立即推，时间轴 ≥1s 间隔或 seek 后立即推）；
  4. 元数据用 `set_metadata`（标题/艺术家/时长），封面用已有的 base64 解码为临时引用或 `souvlaki` 的封面路径/字节接口，仅在换曲时更新。
- 预期结果：Win10/11 系统媒体浮窗显示曲名/封面/进度；系统媒体键与蓝牙耳机按键可控播放/切歌；SMTC 面板可拖动进度并同步回播放器。
- 验收：见 §5 手动清单 S1~S4。

**步骤 1.3：任务栏缩略图播放按钮（仅 Windows）**
- 涉及范围：
  - 新增 `src-tauri/src/platform/taskbar.rs`（约 180 行，`#[cfg(windows)]`，非 Windows 空实现）
  - `src-tauri/src/lib.rs` setup 调用
- 实现要点：
  1. `windows` crate 取主窗口 HWND（Tauri `window.hwnd()`）→ `CoCreateInstance(ITaskbarList3)`；
  2. 三个 `THUMBBUTTON`（prev / play-pause / next），图标可内嵌资源或用运行时生成的 HICON；
  3. 按钮点击通过 `RegisterWindowMessage` 自定义消息进入 Tauri 事件循环 → `app_handle.emit("global-hotkey", ...)` 复用前端已有的热键事件通道（前端零改动）；
  4. 播放状态变化时更新 play/pause 按钮图样（`UpdateThumbButton`）；窗口关闭/退出时 `SetThumbnailTooltip` 清理。
- 预期结果：任务栏悬停主窗口出现三按钮，功能正确，播放中/暂停状态图样切换正确。
- 验收：见 §5 手动清单 T1~T3。

### 阶段 2：音频核心增强（P1，约 4~6 个工作日）

**步骤 2.1：输出设备选择与热切换**
- 涉及范围：
  - `crates/tt-core/src/output.rs`（`AudioOutput::open` 接受目标设备参数；新增 `list_output_devices()`；切换时保留 `PlaybackRing`/音量/播放位置）
  - `crates/tt-core/src/player/decode_thread.rs`（设备失效兜底：输出错误时自动回退默认设备并上报错误事件）
  - `src-tauri/src/commands/player.rs`（3 个新命令）
  - `src/utils/ipc/player.ts` + `src/components/settings/AudioSection.tsx`（设备下拉）
  - 音频设置 JSON（持久化设备名，`""` 表示跟随系统默认）
- 实现要点：
  1. 切换流程：暂停输出回调 → 换设备重建 `AudioOutput`（复用同一 ring buffer 与 `read_pos/write_pos`）→ 恢复，全程 <100ms，用户无感；
  2. 采样率不一致时 rubato 重采样参数需按新设备重建；
  3. 设备拔出（流错误回调触发）→ 自动切默认设备 + Toast 提示。
- 预期结果：设置中可选输出设备；播放中切换不断播、位置不跳变；拔掉当前设备自动回退。
- 验收：见 §5 手动清单 D1~D4。

**步骤 2.2：音量平衡（balance）**
- 涉及范围：
  - `crates/tt-core/src/dsp/mod.rs`（`VolumeProcessor` 增加 `pan: f32`（-1.0 左 ~ +1.0 右），应用等功率衰减法则避免声像移动时响度跳变）
  - `src-tauri/src/commands/player.rs`（`balance_set` / `balance_get`）
  - 前端：`AudioSection` 增加滑杆；`usePlayerEvents` payload 增加 balance 字段回显
- 预期结果：balance 滑杆实时生效、重启恢复、置中为 0。
- 验收：单声道测试音左/右切换可听辨；重启后保持。

**步骤 2.3：暂停/跳转短淡入淡出（防爆音）**
- 涉及范围：
  - `crates/tt-core/src/dsp/fade.rs`（暴露 `trigger_fade_in(ms)` / `trigger_fade_out(ms)`，默认 15ms）
  - `crates/tt-core/src/player/transport.rs`（pause/stop/seek 入口处触发 fade out，resume/open 处 fade in）
- 预期结果：暂停/继续/seek 无"咔"声；与 crossfade 互不干扰（crossfade 场景跳过 micro-fade）。
- 验收：高增益耳机下反复暂停/拖动进度，无可闻爆音。

**步骤 2.4：CUE 分轨支持**
- 涉及范围：
  - 新增 `crates/tt-playlist/src/cue.rs`（解析 REM/FILE/TRACK/TITLE/PERFORMER/INDEX → 分轨列表，INDEX 01 必需，INDEX 00 用于 pre-gap；`mm:ss:ff` → ms）
  - `crates/tt-playlist/src/lib.rs`（`add_files` 遇 `.cue` 展开为 N 个分轨项，条目携带 `{file, start_ms, end_ms, title, artist, track_no}`；`PlaylistItem` 结构扩展为带可选 cue 字段）
  - `crates/tt-core/src/player/transport.rs` + `decode_thread.rs`（**关键**：`open_and_play_at` 支持起始偏移已有的 seek 语义；新增 `end_ms` 边界——decode 线程到 `end_ms` 即按正常 EOF 流程结束，触发下一轨）
  - 前端：`PlaylistPanel` 分轨显示曲名（cue TITLE）而非文件名；`SongInfo` 同理
- 实现要点：
  1. 一个 FLAC + 一个 CUE → 展开为 N 个逻辑曲目，共享物理文件；`tags_read` 对 cue 项直接用 cue 元数据，跳过 lofty；
  2. `end_ms` 判定放在 decode 线程的样本计数处（比事件线程判断位置精度高，避免读过头 0.5s）；
  3. crossfade 到下一分轨（同一物理文件）时注意解码器重新 seek，`PREBUFFER_MS` 逻辑不变。
- 预期结果：含 CUE 的整轨 FLAC 在播放列表正确显示为多轨；分轨间自动切歌、crossfade 正常；cue 内 TITLE/PERFORMER 正确显示。
- 验收：见 §5 手动清单 C1~C4；`tt-playlist` 新增 CUE parser 单元测试（含 GBK 编码 cue、INDEX 00 pre-gap）。

### 阶段 3：歌词时间轴（P1，约 2 个工作日）

**步骤 3.1：歌词全局偏移与调整交互**
- 涉及范围：
  - `crates/tt-core/src/lyrics/mod.rs`（`LyricsEngine` 增加 `offset_ms: i64`，`update(pos)` 内统一应用）
  - `src-tauri/src/commands/lyrics.rs`（`lyrics_set_offset` / `lyrics_get_offset`；偏移持久化到歌词设置 JSON）
  - `src/components/MainPanel/LyricsPanel.tsx` + `KaraokeLine.tsx`（拖动当前行 → `offset = 行时间 - 当前播放位置`；滚轮 → ±500ms/格，按住 Shift ±100ms）
  - `src/hooks/useDesktopLyrics.ts`（桌面歌词同步生效）
- 实现要点：
  1. 偏移仅作用于当前曲目，换歌时重置为 0（与原版行为一致）；可提供"记住偏移"开关；
  2. `lyrics_save_to_file` 提供选项：保存时是否将 offset 写回时间戳（默认写回，保证保存的 .lrc 自洽）；
  3. 拖动/滚轮时实时预览（走既有 20Hz 事件通道回显，无需新事件）。
- 预期结果：歌词整体提前/延后可调，滚轮 500ms 步进与原版手感一致，保存的 .lrc 时间戳已含偏移。
- 验收：见 §5 手动清单 L1~L3。

### 阶段 4：数据与体验（P2，约 4~5 个工作日）

**步骤 4.1：EQ profile 持久化**
- 涉及范围：`src-tauri/src/commands/player.rs`（4 个 profile 命令，存 `eq_profiles.json` 到配置目录）；`src/components/MainPanel/Equalizer.tsx`（预设下拉追加"保存为配置…"，支持删除）
- 预期结果：自定义 EQ 可命名保存、跨重启恢复；内置 PRESETS 保留为只读项。

**步骤 4.2：播放历史**
- 涉及范围：
  - `src-tauri/src/history.rs`（新模块：环形上限 500 条，记录 `{path, title, artist, played_at, duration_listened}`；复用防抖 saver 模式）
  - `src-tauri/src/state.rs`（挂载到 AppState）+ `src-tauri/src/lib.rs`（2 个新命令）
  - 记录时机：decode 线程正常切歌/用户手动切歌时，且播放时长 ≥ 50% 才计入
  - 前端：设置"关于"旁新增"历史"入口或媒体库工具栏（首版只读列表 + 清空按钮即可）
- 预期结果：最近播放可查、可清空；频繁切歌不会写盘风暴（防抖 500ms 合并）。

**步骤 4.3：媒体库目录自动监听**
- 涉及范围：
  - `crates/tt-library/src/lib.rs`（抽出增量扫描函数 `scan_paths_delta(paths) -> bool changed`）
  - `src-tauri/src/library_watch.rs`（新模块：notify watcher，debounce 1s，仅对已扫描根目录生效；受 `library_scanning` 互斥保护）
  - 前端 `LibraryView`：新增"自动更新"开关（默认开，持久化）
- 预期结果：向已扫描目录放入/删除文件后 ≤2s 媒体库自动增减，无需手动扫描；扫描中收到事件则合并到下一次。

**步骤 4.4：示波器（scope）可视化**
- 涉及范围：
  - `crates/tt-core/src/dsp/`（新增 `scope.rs`：从输出前 tap 最近一帧 PCM，降采样到 128 点，环形保存）
  - `src-tauri/src/lib.rs` 事件推送线程：可视化开关开启且播放中时，payload 附加 `scope: f32[128]`（约 512 字节/tick，带宽可忽略）
  - `src/components/MainPanel/`：新增 `Scope.tsx`（Canvas 绘制，与 `Spectrum.tsx` 同模式：`getState()` 非订阅读取，不触发 React 渲染）；频谱/示波器/关闭三态切换菜单
- 预期结果：20fps 流畅波形；切换为关闭时不传输 scope 字段（复用频谱的字段省略模式）。

### 阶段 5：收尾（1 个工作日）

1. `version.json` → 0.5.0，`npm run sync-version`；
2. README 补充 changelog（新增功能/修复/重大变更三段，沿用现有格式）；
3. IPC payload 契约化遗留项：新增类型全部落在 `tt-common`，在 README「命令 API 参考」补全新命令表；
4. 全量回归：`npm run lint && npm run test && npm run build`、`cargo fmt --check && cargo clippy --all-targets`、`cargo test`、`npm run e2e`。

---

## 4. 关键要点与风险注意事项

### 4.1 并发与锁

- **锁顺序铁律**：项目已存在 `PlaylistNextProvider` 内 player ↔ playlist 的嵌套获取。新增任何同时持有 `player` 锁再取 `playlist`/`library`/`history` 锁的路径，必须保持**全局一致的获取顺序**（建议顺序：player → playlist → library → history），否则引入死锁。步骤 2.4（CUE 切歌）和 4.2（历史记录）是最可能踩雷的点。
- **事件推送线程不得新增重活**：SMTC 时间轴更新、scope 取样都在该线程挂载，必须保持每次 tick 总耗时 ≪50ms；souvlaki 调用若可能阻塞，改为 channel 投递给专用线程。

### 4.2 Windows 平台特有

- **SMTC 线程亲和**：WinRT 对象有 apartment 亲和性，`MediaControls` 创建、使用、销毁必须在同一线程（见步骤 1.2），否则偶发 `RPC_E_WRONG_THREAD`。
- **ITaskbarList3 生命周期**：窗口重建（迷你模式切换会 resize 但不重建 HWND；确认即可）、Explorer 重启（taskbarcreated 消息）后需重新初始化按钮。
- **fileAssociations 与安装器**：NSIS 写 HKCU 关联；卸载务必清理，否则残留死关联。开发模式下不要测试关联（会指向调试 exe）。

### 4.3 音频链路

- **换设备的状态保持**（步骤 2.1）：`PlaybackRing` 的 `read_pos/write_pos`、`AtomicVolume`、DSP 链状态全部不得重置；重采样器按新设备采样率重建，注意首帧不要输出旧 resampler 残留样本。
- **CUE 的 end_ms 边界**（步骤 2.4）：必须在 decode 线程按样本数判断，不能在事件线程按 position 判断——20Hz 推送粒度会造成最后一轨尾部溢出或提前截断。
- **micro-fade 与 crossfade 的互斥**：crossfade 混音进行中禁用 pause/seek micro-fade，两层淡变叠加会产生音量凹陷。

### 4.4 数据与契约

- **IPC payload 演进**：新增字段一律可选（缺省安全），旧前端逻辑遇到缺字段不得 panic（现有 `?? fallback` 模式已达标，新代码沿用）。
- **播放列表结构扩展**（cue 字段）是**持久化格式变更**：`playlists.json` 旧文件加载时 cue 字段缺省为 None，保证向后兼容；`load_or_default` 需补兼容测试。
- **历史记录的隐私**：历史仅存本地，清空按钮要真实删除文件内容（不是只清 UI）。

### 4.5 工程流程

- 每个步骤独立 commit，遵循 Conventional Commits；阶段结束跑 §5 自动化验证全集。
- 步骤 1.2 / 1.3 依赖 Windows 真机验证，CI 无法覆盖，请在本地 Windows 环境完成手动清单后才算完成。
- 回滚预案：阶段 1 的三项均为增量插件/新模块，回滚 = 删除注册代码；阶段 2.4 改动 playlist 数据结构，如需回滚需同时回滚前端 cue 显示逻辑。

---

## 5. 改造后的验证方法

### 5.1 自动化验证（每阶段必跑）

```bash
npm run lint && npm run test && npm run build     # 前端
cargo fmt --all -- --check && cargo clippy --all-targets
cargo test -p tt-common -p tt-core -p tt-tags -p tt-playlist -p tt-library
npm run e2e
```

新增单元测试清单（与步骤对应）：

| 测试 | 覆盖内容 |
|---|---|
| `tt-playlist` cue 测试 | CUE 解析（UTF-8/GBK、INDEX 00/01、多 FILE）、分轨展开、旧版 JSON 兼容加载 |
| `tt-core` fade 测试 | micro-fade 与 crossfade 互斥、fade 曲线边界样本为 0 |
| `tt-core` output 测试 | 设备切换后 ring 状态不重置（mock 双设备） |
| `tt-playlist` 原子写测试 | 写盘中断模拟，原文件完好 |
| `src/stores` 测试 | balance/offset 状态归一化、history store |

### 5.2 手动验收清单

**S — SMTC（步骤 1.2）**
- [ ] S1 Win10/11 音量浮窗/系统媒体面板显示曲名、艺术家、封面、进度条
- [ ] S2 蓝牙耳机/键盘媒体键：播放/暂停/上一首/下一首全部生效
- [ ] S3 在系统媒体面板拖动进度 → 播放器跳转到对应位置
- [ ] S4 锁屏界面媒体控件可用；空闲（无曲目）时 SMTC 显示占位而非陈旧信息

**T — 任务栏缩略图（步骤 1.3）**
- [ ] T1 悬停任务栏图标出现 prev/play-pause/next 三按钮，点击功能正确
- [ ] T2 播放/暂停状态切换后按钮图样同步
- [ ] T3 重启 Explorer（任务栏重建）后按钮仍可用（可接受延迟重初始化）

**F — 文件关联/单实例/命令行（步骤 0.2 / 1.1）**
- [ ] F1 应用未启动时双击 mp3 → 启动并播放
- [ ] F2 应用已运行时再双击另一 mp3 → 不开新进程，现有窗口切换播放
- [ ] F3 命令行传多个文件 → 全部入列表并从第一个开始播放
- [ ] F4 连续启动两次 exe → 第二次立即退出，无窗口闪现、无报错弹窗

**D — 输出设备（步骤 2.1）**
- [ ] D1 设置中枚举出所有输出设备，当前设备正确高亮
- [ ] D2 播放中切换设备：不断播、进度不跳、音量/EQ 状态保持
- [ ] D3 播放中拔掉当前设备 → 自动回退默认设备 + Toast 提示
- [ ] D4 选择"跟随系统默认"后改系统默认设备 → 跟随切换

**C — CUE（步骤 2.4）**
- [ ] C1 添加 .cue → 列表展开为多轨，标题/艺术家来自 cue
- [ ] C2 每轨从正确位置开始播（抽查首/中/末轨，误差 <100ms）
- [ ] C3 末轨在 cue 边界结束并触发下一曲（不得播到物理文件结尾）
- [ ] C4 分轨间 crossfade 正常；重启后 cue 列表完整恢复

**L — 歌词时间轴（步骤 3.1）**
- [ ] L1 拖动当前歌词行 → 歌词整体偏移生效，桌面歌词同步
- [ ] L2 滚轮每格 ±500ms（Shift ±100ms），有实时预览
- [ ] L3 保存 .lrc 后重新加载，无需再调即同步；换歌 offset 重置为 0

**H/其它（阶段 4）**
- [ ] H1 播放若干曲目后历史列表正确（<50% 时长不计入）；清空后文件为空
- [ ] W1 扫描目录内增删文件 ≤2s 媒体库自动更新；扫描进行中不冲突
- [ ] V1 示波器 20fps 流畅，与频谱互切正常，关闭后 payload 不含 scope（DevTools 事件面板确认）
- [ ] B1 balance 左右极端位单声道测试音正确偏转，回中无跳变

### 5.3 回归验证

- 播放列表防抖持久化在连续增删/拖动排序下，退出后内容完整（阶段 0 原子写回归）。
- crossfade 全场景回归（v0.2.2 修复的 drain 语义不得被阶段 2.3 破坏）：自动切歌淡出完整、手动切歌立即生效。
- 桌面歌词、迷你模式、全屏播放器与阶段 3/4 改动无交互回归（开启状态下执行 L1~L3、V1）。
