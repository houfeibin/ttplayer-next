# TTPlayer-Next

<p align="center">
  <strong>一款基于 Tauri 2 + Rust + React 19 的现代化跨平台桌面音乐播放器</strong>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.5.0-blue">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-green">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1.96+-orange">
  <img alt="React" src="https://img.shields.io/badge/React-19-black">
  <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2-purple">
  <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ttplayer-next/ttplayer-next/ci.yml?label=CI">
</p>

---

## 目录

- [项目概述](#项目概述)
- [核心功能](#核心功能)
- [技术栈](#技术栈)
- [项目结构](#项目结构)
- [环境要求](#环境要求)
- [快速开始](#快速开始)
- [使用指南](#使用指南)
- [命令 API 参考](#命令-api-参考)
- [开发指南](#开发指南)
- [测试](#测试)
- [贡献规范](#贡献规范)
- [版本变更记录](#版本变更记录)
- [许可证](#许可证)
- [联系方式](#联系方式)

---

## 项目概述

TTPlayer-Next 是一款高性能、轻量级的跨平台桌面音乐播放器，采用 Tauri 2 框架构建，前端使用 React 19 + TypeScript，后端音频引擎完全由 Rust 实现。它支持多种音频格式、实时频谱可视化、歌词同步、桌面歌词、均衡器、皮肤系统等丰富功能，目标是提供 Winamp 时代的精简体验同时融入现代 UI 与跨平台能力。

- 跨平台：Windows / macOS / Linux
- 原生性能：Rust 实现的音频解码、DSP 与输出
- 小体积：最终打包体积远小于 Electron 方案
- 可定制：支持皮肤系统、主题切换、桌面歌词样式自定义

## 核心功能

### 播放与音频

- 多格式解码：MP3、FLAC、WAV、AAC、ALAC、Vorbis、OGG、AC3、APE、XM/Module 音乐
- 播放控制：播放 / 暂停 / 停止 / 上一首 / 下一首 / 跳转进度
- 音量控制与静音
- 播放模式：顺序、循环、随机、单曲循环
- 交叉淡入淡出（Crossfade）：余弦渐变过渡 + ring buffer drain 保证平滑切换
- 环绕声宽度调节
- 实时频谱分析器（256 频段下采样为 64 频段，20fps 推送）

### 均衡器

- 多频段均衡器
- 前置增益（Preamp）调节
- 一键重置

### 歌词

- 本地歌词加载（支持多种格式）
- 在线歌词搜索与下载：**双源直连**（网易云 weapi + QQ 音乐 musicu.fcg），failover 搜索
- 逐字歌词：YRC / QRC 解析为增强 LRC，驱动卡拉OK式逐字高亮
- 每源独立 Cookie 认证：支持匿名访问公共内容，登录后可解锁会员歌词
- 自动匹配歌词
- 歌词保存到文件（保留逐字时序的增强 LRC）
- 桌面歌词悬浮窗（独立窗口，支持字体、颜色、大小自定义）
- 卡拉OK式逐行高亮

### 播放列表

- 添加文件 / 文件夹
- 拖放排序
- 删除 / 清空
- 自动持久化（防抖写入）

### 元数据与标签

- 读取音频文件属性（比特率、采样率、时长等）
- 标签编辑（ID3v2、FLAC、APE 等）
- 文件属性对话框

### 个性化

- 皮肤系统：安装、切换、管理自定义皮肤（.ttskin 包）
- 主题模式：亮色 / 暗色 / 跟随系统
- 统一字体系统：集中管理全局界面字体与歌词字体（系统字体 / 精选字体 / 自定义文件字体）
- 迷你模式
- 全局热键支持

### 系统集成

- 系统托盘图标
- 全局快捷键
- 优雅退出（刷新未保存的播放列表）

## 技术栈

### 前端

| 技术 | 版本 | 用途 |
|------|------|------|
| [React](https://react.dev) | 19 | UI 框架 |
| [TypeScript](https://www.typescriptlang.org) | 5.7 | 类型安全 |
| [Vite](https://vitejs.dev) | 6 | 构建工具与开发服务器 |
| [Zustand](https://github.com/pmndrs/zustand) | 5 | 状态管理 |
| [Vitest](https://vitest.dev) | 3 | 单元测试 |
| [Playwright](https://playwright.dev) | 1.40+ | 端到端测试 |
| [Biome](https://biomejs.dev) | - | Lint 与格式化 |

### 后端（Rust）

| 技术 | 版本 | 用途 |
|------|------|------|
| [Tauri](https://tauri.app) | 2 | 桌面应用框架 |
| Rust Edition | 2024 | - |
| [Symphonia](https://github.com/pdeljanov/Symphonia) | 0.6 | 音频解码（AAC/FLAC/MP3/Vorbis/WAV 等） |
| [cpal](https://github.com/RustAudio/cpal) | 0.15 | 跨平台音频输出 |
| [rustfft](https://github.com/mehcode/rustfft) | 6 | FFT 频谱分析 |
| [rubato](https://github.com/HEnquist/rubato) | 0.14 | 音频重采样 |
| [lofty](https://github.com/Serial-ATA/lofty-rs) | 0.21 | 音频标签读写 |
| [xmrs](https://github.com/jrmuizel/xmrs) | 0.14 | Module 音乐格式 |
| [ape-decoder](https://crates.io/crates/ape-decoder) | 0.3 | APE 格式解码 |
| [oxideav-ac3](https://crates.io/crates/oxideav-ac3) | 0.0.9 | AC3 解码 |
| [reqwest](https://github.com/seanmonstar/reqwest) | 0.12 | HTTP 请求（在线歌词） |
| [tokio](https://tokio.rs) | 1 | 异步运行时 |
| [parking_lot](https://github.com/Amanieu/parking_lot) | 0.12 | 高性能同步原语 |
| [tracing](https://github.com/tokio-rs/tracing) | 0.1 | 结构化日志 |
| [criterion](https://github.com/bheisler/criterion.rs) | 0.5 | 性能基准测试 |

## 项目结构

```
ttplayer-next/
├── src/                          # React 前端
│   ├── components/
│   │   ├── MainPanel/            # 主面板（播放控制、频谱、歌词、播放列表）
│   │   │   ├── TitleBar.tsx / ControlsBar.tsx / SongInfo.tsx
│   │   │   ├── StatusBar.tsx / AddMenu.tsx / PlayModeMenu.tsx
│   │   │   ├── Equalizer.tsx / LyricsPanel.tsx / Spectrum.tsx
│   │   │   ├── PlaylistPanel.tsx / PlaylistTabs.tsx / PlaylistRow.tsx
│   │   │   ├── useWindowMode.ts
│   │   │   └── MainPanel.tsx
│   │   ├── settings/             # 设置面板分区组件（左侧导航布局）
│   │   │   ├── AudioSection.tsx / LyricsSection 系 / SkinSection.tsx
│   │   │   ├── FontsSection.tsx / AboutSection.tsx
│   │   │   └── constants.ts
│   │   ├── icon/                 # 统一图标系统（SVG Sprite + 注册表）
│   │   │   ├── Icon.tsx / IconSprite.tsx / icons.tsx
│   │   │   ├── registry.ts / index.ts
│   │   ├── FontProvider.tsx      # 字体运行时注入与同步
│   │   ├── SettingsPanel.tsx     # 设置面板（导航 + 内容）
│   │   ├── TagEditor.tsx         # 标签编辑器
│   │   ├── FilePropertiesDialog.tsx
│   │   ├── MiniMode.tsx          # 迷你模式
│   │   └── SkinSelector.tsx     # 皮肤选择器
│   ├── hooks/                    # React Hooks
│   ├── stores/                   # Zustand 状态管理
│   ├── skins/                    # 内置皮肤资源
│   ├── utils/                    # 工具函数（IPC 封装等）
│   └── App.tsx
├── src-tauri/                    # Tauri 应用（Rust）
│   ├── src/
│   │   ├── commands/             # Tauri 命令处理器
│   │   │   ├── player.rs
│   │   │   ├── playlist.rs
│   │   │   ├── lyrics.rs
│   │   │   ├── tags.rs
│   │   │   ├── fonts.rs
│   │   │   ├── skin.rs / theme.rs
│   │   │   ├── desktop_lyrics.rs
│   │   │   └── ...
│   │   ├── cookie_store.rs       # 歌词 Cookie 安全存储（OS 凭据管理器）
│   │   ├── window_state.rs       # 窗口位置记忆与恢复
│   │   ├── hotkeys.rs            # 全局快捷键
│   │   ├── tray.rs               # 系统托盘
│   │   └── state.rs              # 应用状态
│   ├── capabilities/             # 按窗口拆分的最小权限
│   │   ├── main.json
│   │   └── lyrics-desktop.json
│   └── tauri.conf.json           # Tauri 配置
├── crates/                       # Rust 工作区子项目
│   ├── tt-common/                # 通用类型与常量
│   ├── tt-core/                  # 音频核心引擎
│   │   └── src/
│   │       ├── codecs/           # 编解码器适配
│   │       ├── dsp/              # 数字信号处理（EQ、淡入淡出、频谱、环绕）
│   │       ├── lyrics/           # 歌词解析、同步、在线服务
│   │       │   ├── crypto.rs     #   网易云 weapi 加密 + QQ DES 解密
│   │       │   ├── netease.rs / qqmusic.rs   # 双源歌词 provider
│   │       │   ├── lrc_convert.rs / parser.rs / timing.rs
│   │       └── player/           # 播放器传输层
│   ├── tt-tags/                  # 标签读写
│   └── tt-playlist/              # 播放列表管理
├── scripts/                      # 构建辅助脚本
│   └── sync-version.mjs          # 集中式版本同步
├── e2e/                          # Playwright 端到端测试
├── .github/workflows/            # CI 配置
├── version.json                  # 单一版本源
└── Cargo.toml                    # Rust 工作区根配置
```

## 环境要求

### 通用要求

- [Node.js](https://nodejs.org/) >= 20
- [npm](https://www.npmjs.com/) >= 10（或 pnpm / yarn）
- [Rust](https://www.rust-lang.org/tools/install) >= 1.96（Edition 2024）

### 平台特定依赖

**Windows**
- MSVC 构建工具（Visual Studio Build Tools）
- WebView2（Windows 10/11 通常已预装）

**macOS**
- Xcode Command Line Tools
```bash
xcode-select --install
```

**Linux**（Debian/Ubuntu）
```bash
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev pkg-config
```

## 快速开始

### 1. 克隆仓库

```bash
git clone https://github.com/ttplayer-next/ttplayer-next.git
cd ttplayer-next
```

### 2. 安装前端依赖

```bash
npm install
```

### 3. 开发模式运行

```bash
npm run tauri dev
```

此命令会同时启动 Vite 开发服务器（`http://localhost:5173`）和 Tauri 后端开发构建，首次运行会编译 Rust 依赖，耗时较长。

### 4. 构建生产版本

```bash
npm run tauri build
```

构建产物位于 `src-tauri/target/release/bundle/`，包含对应平台的安装包。

## 使用指南

### 基本操作

1. **打开文件**：点击「添加」按钮选择音频文件，或直接拖放文件到窗口
2. **播放控制**：使用底部播放栏的播放/暂停/上一首/下一首按钮
3. **音量**：拖动音量滑块调节
4. **进度跳转**：点击进度条任意位置跳转

### 歌词

- 加载本地歌词：在歌词面板右键选择「加载歌词文件」
- 在线搜索：选择「在线搜索歌词」并从结果中选择（网易云优先，失败自动回退 QQ 音乐）
- Cookie 认证：在设置「歌词」页填写网易云 / QQ 音乐 Cookie，可解锁会员歌词；不填写亦可匿名获取公共歌词
- 桌面歌词：在设置中开启桌面歌词悬浮窗

### 均衡器

- 点击工具栏的均衡器图标打开
- 调节各频段增益
- 可调整前置增益
- 点击「重置」恢复默认

### 皮肤

- 点击皮肤选择器图标
- 选择已安装的皮肤
- 安装新皮肤：选择 `.ttskin` 文件

### 迷你模式

- 切换至迷你模式以节省桌面空间
- 再次点击恢复完整界面

### 全局快捷键

应用支持全局媒体快捷键，可在系统托盘菜单中查看与管理。

## 命令 API 参考

TTPlayer-Next 通过 Tauri 的 IPC 机制暴露了一系列命令，前端通过 `@tauri-apps/api` 的 `invoke` 调用。以下是主要命令分组：

### 播放控制

| 命令 | 说明 |
|------|------|
| `player_play` | 播放当前曲目 |
| `player_pause` | 暂停 |
| `player_stop` | 停止 |
| `player_toggle` | 播放/暂停切换 |
| `player_get_state` | 获取播放状态 |
| `player_seek` | 跳转到指定位置（毫秒） |
| `player_set_volume` | 设置音量（0-100） |
| `balance_set` / `balance_get` | 设置/获取左右声道平衡（-1.0 左 ~ +1.0 右，v0.5.0） |
| `player_get_output_devices` | 枚举输出设备（v0.5.0） |
| `player_set_output_device` | 运行时切换输出设备（"" = 跟随系统默认，不断播，v0.5.0） |
| `player_get_current_output_device` | 当前输出实际绑定的设备名（v0.5.0） |
| `scope_set_enabled` / `scope_get_enabled` | 示波器可视化开关（开启且播放中时事件 payload 附带 `scope`，v0.5.0） |

### 均衡器

| 命令 | 说明 |
|------|------|
| `eq_get_bands` | 获取各频段增益 |
| `eq_set_band` | 设置指定频段增益 |
| `eq_get_preamp` | 获取前置增益 |
| `eq_set_preamp` | 设置前置增益 |
| `eq_reset` | 重置均衡器 |
| `eq_save_profile` | 将当前 EQ 保存为命名配置（按名 upsert，存 `eq_profiles.json`，v0.5.0） |
| `eq_list_profiles` | 列出用户保存的 EQ 配置（v0.5.0） |
| `eq_load_profile` | 应用指定配置到当前 EQ（v0.5.0） |
| `eq_delete_profile` | 删除指定配置（v0.5.0） |

### 播放列表

| 命令 | 说明 |
|------|------|
| `playlist_add_files` | 添加文件（v0.5.0 起自动识别 `.cue` 并展开分轨） |
| `playlist_add_folder` | 添加文件夹 |
| `playlist_get_items` | 获取列表项 |
| `playlist_next` / `playlist_prev` | 上一首 / 下一首 |
| `playlist_play_index` | 播放指定索引 |
| `playlist_clear` | 清空列表 |
| `playlist_remove` | 移除指定项 |
| `playlist_move_item` | 移动列表项 |
| `playlist_get_play_mode` / `playlist_set_play_mode` | 获取/设置播放模式 |

### 歌词

| 命令 | 说明 |
|------|------|
| `lyrics_load` | 加载本地歌词 |
| `lyrics_search` | 搜索歌词 |
| `lyrics_auto_load` | 自动匹配加载 |
| `lyrics_search_online` | 在线搜索（双源 failover：网易云优先 → QQ 音乐回退） |
| `lyrics_load_online` | 加载在线歌词（按 `source` 路由：weapi / musicu.fcg） |
| `lyrics_save_to_file` | 保存歌词到文件（保留逐字时序的增强 LRC；保存时用户偏移会写回时间戳，v0.5.0） |
| `lyrics_get_lines` | 获取歌词行 |
| `lyrics_set_offset` / `lyrics_get_offset` | 设置/获取歌词时间轴用户偏移（ms，换歌自动归零，v0.5.0） |
| `lyrics_set_cookie` / `lyrics_get_cookie` / `lyrics_has_cookie` | 设置 / 获取 / 查询某 provider 的 Cookie（netease / qqmusic） |
| `lyrics_list_providers` | 列出可用歌词 provider |

### 播放历史

| 命令 | 说明 |
|------|------|
| `history_get_recent` | 最近播放记录（新→旧，上限 500 条；仅记录收听 ≥50% 的曲目，v0.5.0） |
| `history_clear` | 清空播放历史（真实删除 `history.json` 内容，v0.5.0） |

### 媒体库

| 命令 | 说明 |
|------|------|
| `library_scan` | 扫描目录重建媒体库 |
| `library_get` / `library_get_status` / `library_clear` | 获取库 / 扫描状态 / 清空库 |
| `library_get_cover` | 按曲目路径懒加载封面 |
| `library_watch_get_enabled` / `library_watch_set_enabled` | 媒体库目录自动监听开关（目录文件增删 ≤2s 自动增量更新，v0.5.0） |

### 标签与文件

| 命令 | 说明 |
|------|------|
| `tags_read` / `tags_write` | 读取/写入标签 |
| `file_get_properties` | 获取文件属性 |

### 字体

| 命令 | 说明 |
|------|------|
| `fonts_scan` | 扫描系统字体（按平台识别字体目录） |
| `fonts_add_source_dir` / `fonts_remove_source_dir` | 添加 / 移除自定义字体来源目录 |
| `fonts_get_settings` | 获取字体设置（全局字体 / 歌词字体） |
| `fonts_set_global` / `fonts_set_lyrics` | 设置全局界面字体 / 歌词字体 |
| `fonts_load_base64` | 按 family 读取自定义字体文件并返回 base64 |
| `fonts_reset` | 恢复默认字体 |

### 皮肤与主题

| 命令 | 说明 |
|------|------|
| `skin_list` | 列出已安装皮肤 |
| `skin_apply` | 应用皮肤 |
| `skin_install` | 安装皮肤 |
| `skin_delete` | 删除皮肤 |
| `theme_get_mode` / `theme_set_mode` | 获取/设置主题模式（亮色 / 暗色 / 跟随系统） |

### 桌面歌词

| 命令 | 说明 |
|------|------|
| `desktop_lyrics_get` | 获取桌面歌词设置 |
| `desktop_lyrics_set` | 更新桌面歌词设置 |
| `desktop_lyrics_reset` | 重置为默认 |

### 事件

后端通过 `app_handle.emit` 推送事件，前端使用 `listen` 监听：

| 事件 | 说明 |
|------|------|
| `player-state-update` | 播放状态更新（约 20fps，含位置、音量、频谱、歌词；v0.5.0 起含 `balance` 回显，示波器开启且播放中附 `scope: f32[128]`；Idle 时降频发送） |
| `desktop-lyrics-settings-changed` | 桌面歌词设置变更（跨窗口同步） |
| `fonts-settings-changed` | 字体设置变更（跨窗口同步） |
| `output-device-fallback` | 输出设备失效自动回退系统默认（如 USB 耳机拔出，v0.5.0） |
| `library-updated` | 媒体库目录监听增量扫描后有变化（payload 为 `LibrarySummary`，v0.5.0） |
| `global-hotkey` | 任务栏缩略图按钮点击转发（payload `"prev"` / `"play_pause"` / `"next"`，仅 Windows，v0.5.0） |

> 注：`desktop_lyrics_set` 命令参数使用 camelCase 键名（`fontSize`、`fontFamily`、`fontColor`），Tauri 2 会自动转换为 Rust 的 snake_case 参数。

## 开发指南

### 常用脚本

```bash
# 开发
npm run tauri dev

# 前端开发服务器（仅 UI）
npm run dev

# 类型检查 + 构建
npm run build

# Lint
npm run lint

# 格式化
npm run format

# 版本同步（单一版本源 → 所有消费方）
npm run sync-version
```

### Rust 开发

```bash
# 检查
cargo check

# 运行测试（库 crate）
cargo test -p tt-common -p tt-core -p tt-tags -p tt-playlist

# 性能基准测试
cargo bench -p tt-core

# Clippy 检查
cargo clippy --all-targets

# 格式化
cargo fmt --all
```

### 架构说明

- **事件推送线程**：后端在 `setup` 中启动一个后台线程，每 50ms（20fps）向前端推送 `player-state-update` 事件，包含播放状态、位置、音量、频谱（下采样 256→64 频段）、歌词同步信息。元数据（含 base64 封面图）仅在文件切换或标签异步读取完成时推送，避免每帧传输大体积数据。空闲优化：处于 `Idle` 且状态签名未变化、未到心跳间隔（约 1s）时跳过推送；非播放状态省略 `spectrum` 字段（前端自动归零），减少挂机时的 IPC 空转。
- **状态管理**：后端使用 `Arc<Mutex<...>>` 与 `parking_lot` 管理共享状态；前端使用 Zustand store 镜像后端状态。
- **DSP 子系统**：均衡器、交叉淡入淡出、频谱分析、环绕声等均以独立子模块实现，使用各自的细粒度锁，避免阻塞传输层。
- **歌词引擎**：随事件推送线程同步更新当前行索引与进度，前端无需单独轮询。

### 版本管理

项目采用集中式版本管理：`version.json` 是唯一版本源，修改后运行 `npm run sync-version` 即可同步至所有消费方。每次 `npm run dev` / `npm run build` 时通过 `predev` / `prebuild` 钩子自动同步，无需手动操作。

| 消费方 | 方式 |
|--------|------|
| `Cargo.toml` `[workspace.package]` | 5 个 Rust crate 通过 `version.workspace = true` 继承 |
| `package.json` | npm 包版本 |
| `src-tauri/tauri.conf.json` | Tauri exe 元数据 |
| `src/version.ts`（自动生成） | 前端 `import { APP_VERSION } from '@/version'` |
| Rust 编译时 | `build.rs` 注入 `APP_VERSION` 环境变量 → `env!("APP_VERSION")` |

> `src/version.ts` 由同步脚本自动生成，已加入 `.gitignore`，无需提交。

### 编码规范

- 前端使用 Biome 进行 lint 与格式化：`npm run lint` / `npm run format`
- Rust 使用 rustfmt 与 clippy：`cargo fmt --all -- --check` / `cargo clippy`
- UI 文本元素：主文本透明度 >= 0.7，次文本透明度 >= 0.5，确保可读性
- 播放符号（播放/暂停）使用 `viewBox="0 0 24 24"` 的 SVG 图标，避免 Unicode 字符导致的对齐问题
- 桌面歌词字体大小范围 12-48px，字体颜色使用 `#RRGGBB` 格式

## 测试

### 前端单元测试

```bash
npm run test          # 运行一次
npm run test:watch    # 监听模式
npm run test:ui       # UI 界面
```

### 端到端测试

```bash
npm run e2e           # 运行 Playwright 测试
npm run e2e:ui        # UI 界面
```

### Rust 测试

```bash
cargo test -p tt-common -p tt-core -p tt-tags -p tt-playlist
```

## 贡献规范

欢迎提交 Issue 与 Pull Request！请遵循以下流程：

1. **Fork** 本仓库
2. 创建特性分支：`git checkout -b feature/your-feature`
3. 提交更改：请使用清晰的提交信息，说明「为什么」而不仅是「做了什么」
4. 确保通过所有检查：
   ```bash
   npm run lint && npm run test && npm run build
   cargo fmt --all -- --check && cargo clippy --all-targets
   cargo test -p tt-common -p tt-core -p tt-tags -p tt-playlist
   ```
5. 提交 Pull Request 到 `main` 分支，并描述变更内容与动机

### 提交信息约定

建议使用约定式提交（Conventional Commits）格式：

```
<type>(<scope>): <subject>

<body>
```

常用 type：`feat`（新功能）、`fix`（修复）、`refactor`（重构）、`docs`（文档）、`test`（测试）、`chore`（构建/工具）。

## 版本变更记录

### v0.5.0

本次发布对标 [Sonic853/TTPlayer](https://gitee.com/Sonic853/TTPlayer)（千千静听逆向复刻版）补齐系统集成与播放核心行为，聚焦「系统集成及格线 + 老用户肌肉记忆 + 体验丰富度」三条主线。

#### 新增功能

- **SMTC 系统媒体控制**（仅 Windows）：集成 `souvlaki`，系统音量浮窗/媒体面板显示曲名、艺术家、封面（自动落盘临时文件）与进度条；蓝牙耳机/键盘媒体键与系统面板的播放/暂停/上一首/下一首/跳转/音量全部生效。WinRT 对象持有于专用线程（apartment 亲和），状态经 channel 投递，不阻塞 20Hz 推送线程
- **任务栏缩略图按钮**（仅 Windows）：`windows` crate 直调 `ITaskbarList3`，悬停任务栏图标显示 prev/play-pause/next 三按钮（GDI 绘制 16×16 ARGB 图标），点击经 WM_COMMAND 子类化转发；`TaskbarCreated` 消息触发 Explorer 重启后自动重初始化
- **单实例保护 + 文件关联 + 命令行打开**：`tauri-plugin-single-instance` 首位注册，二次启动立即转交 argv 退出；`tauri.conf.json` 配置音频扩展名 `fileAssociations`（NSIS 安装时写注册表）；命令行传多个文件全部入列并从第一个开始播放
- **输出设备选择**：设置页枚举所有输出设备并可运行时热切换（不断播、进度不跳、音量/EQ 保持，10ms 淡出 → 重建输出 → 15ms 淡入）；设备拔出/流失败自动回退系统默认并发 Toast 提示；选择"跟随系统默认"后跟随系统切换
- **左右声道平衡（balance）**：`VolumeProcessor` 新增 pan（线性衰减声像法则，不放大对侧声道），设置页滑杆实时生效，20Hz 事件回显
- **暂停/跳转防爆音（micro-fade）**：pause/stop/seek 前 15ms 淡出、resume 15ms 淡入（`AtomicFade` 在输出回调逐样本生效）；crossfade 进行中自动跳过，两层淡变不叠加
- **CUE 分轨支持**：自研轻量 parser（UTF-8 BOM / UTF-8 / chardetng GBK 兜底），添加 `.cue` 自动展开为多逻辑曲目（`path#N`），TITLE/PERFORMER 正确显示；分轨起点样本精确 seek、终点在 decode 线程按样本数截断（防 10s 预缓冲溢出播到下一轨）；分轨间跳过 crossfade 预缓冲（下一轨解码器暂不支持起始偏移）
- **歌词时间轴调整**（原版标志性交互）：滚轮 ±500ms/格（Shift ±100ms 微调）、拖动当前歌词行按行高折算偏移；偏移实时作用于后端引擎（20Hz 回显预览），桌面歌词/全屏播放器同步；`lyrics_save_to_file` 保存时偏移写回时间戳；换歌自动归零；偏移徽标点击归零
- **EQ 自定义配置持久化**：当前 EQ 可命名保存（`eq_profiles.json`，原子写，上限 50 个），均衡器页一键应用/删除，内置预设保留为只读
- **播放历史**：新增 `history.rs`（环形上限 500 条，`history.json` 原子写 + 防抖 saver）；20Hz 推送线程逐 tick 累计真实收听时长（seek 回退不计入），仅收听 ≥50% 的曲目计入；设置页新增「历史」标签页（只读列表 + 两步确认清空，真实删除文件内容）
- **媒体库目录自动监听**：`notify` v6 递归监听 `scanned_root`，1s 防抖合并事件后增量扫描（路径集合未变化时不读任何标签）；工具栏新增「自动更新」开关（默认开、持久化）；变化后广播 `library-updated` 自动刷新前端
- **示波器可视化**：`dsp/scope.rs` 在输出回调 pre-volume 处 tap PCM（与频谱同点、与输出增益无关），环形保存单声道混合；推送线程按开关附加 `scope: f32[128]`（关闭时字段完全省略）；频谱/示波器/关闭三态循环切换按钮（持久化），歌词面板背景与全屏播放器均生效
- **皮肤系统扩展**：新增 5 套内置皮肤（rice-paper 宣纸 / deep-space 深空 / celadon 青瓷 / mono-slate 灰阶 / cream-peach 蜜桃），共 11 套；`colors_light` 使每套皮肤自带浅色版配色（缺省两级回退框架灰阶），旧 6 套皮肤浅色版补齐，存量安装自动回填缺失键（不覆盖用户编辑）
- **皮肤/主题选中态持久化**：皮肤选中写入 `current_skin`（与 `theme_mode` 同风格），重启自动恢复上次皮肤；深浅主题模式沿用既有 `theme_mode` 持久化
- **全屏播放器视觉统一**：背景栈与标准模式完全一致（皮肤面板图 + accent 光晕 + 三段底色渐变，切换无色差）；顶部控制按钮/皮肤弹层去除黑色遮罩改主题自适应；底部控制栏黑色渐变带改为底色淡入；皮肤切换色点直接取各皮肤真实 accent 主色；全屏歌词配色与标准模式对齐（当前行已唱部分走 accent、未唱部分接用户歌词颜色设置）

#### 修复的问题

- **播放列表持久化原子写**：`playlists.json` 改为 tmp + rename 原子写，连续增删/拖动排序下意外退出不再损坏列表文件
- **FLAC 时长 / 播放列表启动加载** 等此前版本遗留问题修复（详见各阶段提交）
- **点击播放闪退（0xC0000005）**：任务栏 `ITaskbarList3` 重建包装无 AddRef、Drop 触发 Release 将引用计数减至 0，二次调用走已释放 vtable；改为 `ManuallyDrop` 永不 Release（与启动时故意泄漏一次引用的设计自洽）
- **启动白屏**：viz store 在 zustand creator 内 return 前调用 `get()` 导致模块加载崩溃；重构为模块级同步 + `onRehydrateStorage` 恢复钩子，附回归测试
- **桌面歌词窗口位置/大小重启失效**：几何持久化从 WebView2 localStorage（位于 TEMP、易被清理且异常退出不落盘）迁移到 `desktop_lyrics_settings.json`，新增 `geometry_horizontal`/`geometry_vertical` 字段（旧配置无缝兼容）
- **迷你模式歌词颜色不随皮肤**：`MiniMode.module.css` 硬编码默认紫改为皮肤变量（歌词正文走 `--text-primary`、封面碟走 `--accent-light` 等）
- **CSS Module 硬编码颜色清理**：均衡器/标签编辑器/属性对话框/Toast/删除按钮/歌词偏移徽章等 12 处统一走语义变量；皮肤引擎新增 `--color-warning-rgb`（深浅两块）
- **lofty 日志刷屏**：`MPEG: Using bitrate to estimate duration` WARN 过滤为仅 error 级别可见

#### 工程与维护

- 新增 IPC 命令类型（`EqProfile` / `HistoryEntry` / `CueTrack` 等）统一落入 `tt-common` 契约层；`PlayerStateEvent` 新增 `balance` / `offsetMs` / `scope` 可选字段（旧前端缺省安全）
- 锁顺序铁律固化：player → playlist → library → history（播放历史结算在释放 player 锁之后进行）
- README 命令 API 参考补全全部新增命令与事件
- `package.json` 增加 `engines: node >=18`（Vite/Tauri v2 硬性要求，旧 Node 会报 `||=` 语法错误）
- 均衡器界面文案中文化（预设名/前置增益标签），逻辑键名保持英文不变

#### 重大变更

- `player-state-update` payload 扩展 `balance` / `scope` 字段，`lyrics` 子对象扩展 `offsetMs`（均为可选，pre-0.5 后端缺省安全）
- `playlists.json` 条目新增可选 `cue` 字段（旧文件缺省 `None` 向后兼容）
- 安装器新增音频文件关联（NSIS HKCU）；开发模式下请勿测试关联（会指向调试 exe）
- 歌词用户偏移为会话级设置（换歌归零，与原版行为一致）；按曲目记忆偏移待后续版本

---

### v0.4.0

本次发布为次版本更新，聚焦于歌词服务全新架构（双源直连 + 逐字歌词 + 安全 Cookie 存储）、统一字体与图标系统、设置页体验重构、前后端组件拆分与性能优化，并移除格式转换与批量标签编辑功能。

#### 新增功能

- **歌词服务全新架构**：在线歌词由第三方聚合 API（52vmy）替换为**网易云 + QQ 音乐官方接口直连**，支持 failover 搜索（网易云优先 → QQ 音乐回退）。`LyricsProviderRegistry` 统一管理多 provider，按 `source` 字段路由歌词获取
  - 网易云：weapi 加密（AES-128-CBC 双层 + 教科书 RSA），端点 `music.163.com/weapi/*`
  - QQ 音乐：`musicu.fcg` 直连，逐字歌词经 3-stage DES-EDE2 解密 + zlib inflate
- **逐字歌词支持**：YRC / QRC 逐字格式解析为增强 LRC（`[mm:ss.xx]<mm:ss.xx>word`），复用 `KaraokeLine` 组件实现卡拉OK逐字高亮，主界面与桌面歌词窗口均生效
- **双源 Cookie 认证**：每 provider 独立 Cookie，支持匿名访问公共内容，填写后可解锁会员歌词
- **歌词 Cookie 安全存储**：Cookie 从明文 JSON 迁移至 **OS 安全凭据管理器**（Windows DPAPI/Credential Manager、macOS Keychain、Linux keyutils）；旧明文 `lyrics_cookies.json` 启动时自动迁移并删除，keyring 不可用时才回退明文并告警
- **增强 LRC 持久化**：`lrcfile_to_string` 序列化时保留 `words` 逐字时序，在线获取的歌词保存到磁盘后仍可复现逐字高亮
- **统一字体系统**：新增 `FontsSection` 集中管理字体来源目录、**全局界面字体**与**歌词字体**（系统字体 / 精选字体 / 自定义文件字体合并为单个下拉）；自定义字体文件拷贝到应用数据目录持久化，经 base64 data URI 注册字体族。`FontProvider` 运行时注入 `--font-body` 并监听 `fonts-settings-changed` 跨窗口实时同步
- **设置页全新布局**：设置面板改为左侧导航 + 右侧内容区（音频 / 歌词 / 外观 / 关于）；<640px 时切换为横向滚动导航的纵向布局。`SettingsPanel` 按职责拆分为 `settings/` 目录下的 `AudioSection`、`CookieSection`、`MainLyricsSection`、`DesktopLyricsSection`、`FontsSection`、`SkinSection`、`AboutSection`
- **统一图标系统**（Project C 阶段一）：新增 `Icon` 组件与运行时 SVG Sprite 注入（`IconSprite` 将 `ICON_SYMBOLS` 内联注入 DOM），`registry.ts` 统一管理图标 key、来源类型（sprite/image/glyph/emoji）与皮肤图标覆盖；重新设计了迷你模式与均衡器按钮图标（24×24 矢量、统一描边与圆角）
- **主窗口固定尺寸 + 位置记忆**：主窗口固定 400×600、不可缩放、禁用最大化；`window_state.rs` 持久化窗口位置（原子写入 `.tmp` + rename、显示器可见性校验、move/resize 防抖 250ms 落盘、异常时回退居中）
- **主题模式完善**：支持亮色 / 暗色 / 跟随系统三种模式，设置「外观」与皮肤选择页均可切换并实时同步
- **右键菜单控制**：新增全局右键菜单治理，仅自定义标题栏左上角显示上下文菜单（设置 / 媒体库 / 皮肤 / 全屏），其余区域禁用系统右键
- **窗口权限最小化**：capabilities 按窗口拆分 `main.json`（完整窗口控制 + webview 创建）与 `lyrics-desktop.json`（关闭 / 尺寸 / 位置 / 鼠标穿透），收敛攻击面

#### 修复的问题

- **歌词 Cookie 明文落盘**：网易 / QQ 凭据原明文写入 `lyrics_cookies.json`，现改用 OS 凭据管理器加密存储（见「新增功能」）
- **窗口位置丢失 / 闪现**：应用重启后主窗口位置不记忆且启动时闪现，现通过 `window_state.rs` 记录位置、`visible:false` + 恢复后再 `show()` 消除闪烁

#### 性能改进

- **空闲推送降频**（P0）：`Idle` 且状态签名未变化、未到心跳间隔时跳过 `player-state-update` emit，长挂机时 IPC 空转近乎归零
- **频谱负载削减**（P0）：非播放状态不再每 tick 传输 64 个零值频谱字段，前端 `Spectrum` 组件对非 Playing 状态自动归零
- **元数据按需推送**：仅在文件切换或标签异步读取刚完成时才 Clone 并推送含 base64 封面的 metadata，避免每 50ms 持锁传输大体积数据

#### 工程与维护

- **组件拆分**：`SettingsPanel` 拆分为各 Section 子组件；`MainPanel` 拆出 `TitleBar`、`ControlsBar`、`SongInfo`、`StatusBar`、`AddMenu`、`PlayModeMenu` 与 `useWindowMode` hook，单文件体积显著下降
- **lint 体系落地**：新增 `biome.json` 启用推荐规则，ci.yml 接入 `npm run lint`
- **文档与残留清理**：删除根目录噪音文件 `1.md` / `2.md`、旧批量编辑页面 `batch-editor.html`

#### 重大变更

- **移除格式转换功能**：删除「格式转换」UI、`format_converter` 相关命令（`convert_files` / `convert_get_formats`）及底层 `convert` 模块
- **移除批量标签编辑功能**：删除「批量标签编辑」独立窗口与相关命令（`tags_read_batch` / `tags_write_batch`）
- **歌词服务 API 破坏性变更**：
  - 移除 `lyrics_set_token` / `lyrics_get_token` / `lyrics_has_token`、`lyrics_get_servers` / `lyrics_set_servers`
  - 新增 `lyrics_set_cookie` / `lyrics_get_cookie` / `lyrics_has_cookie` / `lyrics_list_providers`
  - 旧 `lyrics_token` 文件不再读取；`lyrics_cookies.json` 明文文件启动时自动迁移至 OS 凭据管理器后删除

---

### v0.3.0

本次发布为次版本更新，聚焦于媒体库管理能力扩展、视觉一致性深度修复、皮肤生态丰富与菜单渲染架构改进。

#### 新增功能

- **媒体库清空功能**：新增 `library_clear` Tauri 命令与 `ClearLibraryDialog` 二次确认对话框，支持一键清空 tracks / albums / artists / genres 全部条目。安全策略：仅移除库内索引，不删除磁盘音频文件（重新扫描即可恢复）；扫描进行中拒绝清空操作防止竞态；清空按钮在库为空或扫描中时自动禁用并显示红色警告样式；对话框展示受影响条目数量（tracks / albums / artists / genres）并提供焦点陷阱、Esc 关闭、遮罩点击关闭等无障碍交互
- **2 套新皮肤**：内置皮肤扩展至 6 套
  - **琥珀夕阳**（sunset）：深棕黑底 + 琥珀橙 accent，现代简约风格，大圆角 10px，Inter + JetBrains Mono 字体
  - **午夜香槟金**（gold）：深炭灰底 + 香槟金 accent，经典风格，小圆角 4px，Segoe UI 字体
  两套皮肤均配置了完整的频谱配色（top / bottom / peak）与显式 `accent_light`，确保亮 / 暗主题下均有协调视觉表现

#### 修复的问题

- **P1 危险色硬编码**：LibraryView 8 处硬编码 `#e94560` 替换为皮肤暴露的 `--color-danger` 与新增的 `--color-danger-rgb` 变量。`skin.rs` 的 `generate_css()` 新增 `--color-danger-rgb` 暴露（暗色 `248, 113, 113` / 浅色 `220, 38, 38`），ClearLibraryDialog、ScanDialog、LibraryToolbar 的危险 / 错误提示样式全面跟随皮肤主题
- **P2 皮肤背景图未应用**：LibraryView `.container` 不读取 `--bg-panel-image` 系列变量，导致皮肤背景图在媒体库完全不显示。改为多层 `background` 简写（image + position / size + repeat + fallback color）
- **P3 圆角不跟随皮肤**：LibraryView 硬编码圆角，不跟随 `--border-radius`。已统一为 `var(--border-radius, 16px)`，并补充 `overflow: hidden` + `position: relative` 保证子内容正确裁切
- **P4 幽灵变量**：9 个 CSS 文件中 19 处 `var(--skin-accent, var(--accent))` 与 2 处 `var(--text-tertiary, var(--text-secondary))` 从未定义，永远 fallback。已直接替换为 `var(--accent)` 与 `var(--text-secondary)`，消除冗余 fallback 链
- **P5 hover 风格不一致**：7 个文件 9 处 hover 规则使用 `var(--bg-tertiary)`，与 MainPanel 中性按钮 `rgba(var(--text-primary-rgb), 0.08)` 风格不符。已统一为半透明叠加，亮 / 暗主题下表现更协调
- **菜单被父容器裁切**：添加文件菜单、播放模式菜单、播放列表 tab 菜单原直接渲染在父容器内，受 `overflow: hidden` 与 `backdrop-filter` containing block 影响被裁切。改为通过 React Portal 挂载到 `document.body`，并添加 resize / scroll 事件监听动态重算位置

#### 改进

- **`--color-danger-rgb` 暴露**：皮肤系统新增 RGB 三元组暴露，遵循 `--accent-rgb` / `--text-primary-rgb` 既有模式，供 `rgba(var(--color-danger-rgb), 0.08)` 等半透明叠加使用
- **LibraryView 容器视觉一致性**：主容器统一 `border-radius` + `overflow: hidden` + `position: relative` + `user-select: none`，与 MainPanel 视觉规范对齐

#### 重大变更

无

---

### v0.2.2

本次发布聚焦于 Crossfade 淡入淡出过渡可靠性修复、批量标签编辑与集中式版本管理。

#### 新增功能

- **批量标签编辑**：播放列表新增「多选」模式，可同时选中多个文件进行标签编辑。支持字段级应用开关（仅修改勾选的字段）、两种写入模式（覆盖写入 / 仅填充空字段）、独立编辑窗口（皮肤/主题与主窗口实时同步）。后端使用 `lofty` 的原子临时文件策略保证写入安全

#### 修复的问题

- **Crossfade 切歌提前截断**：自动切歌时前一首歌曲被突然切断、淡入淡出效果完全无声。根因为 crossfade 混音完成后立即设置 `Stopped` 状态，前端随即调用 `playNext()` → `stop_inner()` flush 环形缓冲（10 秒容量），导致尚未播放的淡出尾部数据被全部丢弃。修复方案：混音完成后先等待 ring buffer 被 output callback 完全 drain（`read_pos` 追上 `write_pos`），再向事件推送线程发送 `Stopped`，确保淡出混音数据完整播放后再触发切歌。Drain 等待含三重保护：ring 排空检测、状态变更中止（手动切歌不阻塞）、自适应超时（缓冲时长 + 3 秒余量）
- **Crossfade 完成信号竞态**：修复 `crossfade_pending` 与 `state=Stopped` 两个原子变量写入顺序不当导致的竞态窗口。原顺序为先清 `crossfade_pending` 再设 `Stopped`，事件推送线程在两个写入间隙可能观察到 `crossfadePending=false` + `state=Playing`，错误清除 `crossfadeActiveRef`，导致随后收到的 `Stopped` 不再触发 `playNext`，播放卡住。修正为先设 `Stopped` 再清 `crossfade_pending`
- **关于面板版本号过时**：SettingsPanel 中硬编码版本 `0.1.0`，与实际 `0.2.1` 不一致。改为动态导入 `src/version.ts` 的 `APP_VERSION` 常量

#### 改进

- **集中式版本管理**：新增 `version.json` 作为项目唯一版本源，修改一处即可全局生效；创建 `scripts/sync-version.mjs` 同步脚本自动传播至 `Cargo.toml`、`package.json`、`tauri.conf.json`、`src/version.ts`；集成 `predev` / `prebuild` npm 钩子实现开发/构建时自动同步；`build.rs` 编译时注入 `APP_VERSION` 环境变量供 Rust 代码使用
- **PlaybackRing 新增 `wait_until_drained` 方法**：基于 `read_notify`（`advance_read` 信号）的异步等待，驱动 crossfade drain 循环，零 CPU 轮询

#### 重大变更

无

---

### v0.2.1

本次发布为修复补丁版本，聚焦于桌面歌词皮肤同步、CSP 安全策略、LRC 歌词编码识别及 Windows 构建稳定性。

#### 新增功能

- **LRC 传统编码自动识别**：LRC 歌词文件现支持自动检测并转换 GBK / Big5 / Shift-JIS 等传统编码至 UTF-8，匹配国内主流音乐应用的解码行为，解决中文歌词乱码问题。解码顺序：UTF-8 BOM → 原生 UTF-8 → `chardetng` 编码检测兜底
- **LRC 文件名大小写不敏感匹配**：`search_lrc_files` 改为大小写不敏感匹配 `.lrc` 扩展名与文件名（如 `Song.LRC` 可匹配 `song.mp3`），适配 Windows 大小写不敏感文件系统及用户下载习惯
- **NSIS 安装包简体中文**：Windows 安装包添加简体中文语言支持

#### 修复的问题

- **桌面歌词皮肤切换不同步**：修复桌面歌词窗口完全不跟随主窗口皮肤切换的问题。根因为多重故障叠加：
  1. `emitTo('lyrics-desktop', 'skin-changed')` 静默失败（`.catch(() => {})`）且无重试 → 添加 3 次重试 + 指数退避（80ms/160ms）
  2. Tauri 2 dev 模式下 Vite 注入 CSP nonce 导致 `'unsafe-inline'` 被忽略，`<style>` 元素的 `textContent` 赋值被阻止 → 改用 `CSSStyleSheet` 构造样式表（`adoptedStyleSheets` API），绕过 CSP inline 限制
  3. 缺少诊断日志无法定位故障点 → 全链路添加日志（emit 成功/失败、listener 注册、CSS 注入、payload 校验）
- **CSP 阻止 IPC 通信**：Tauri 2 的 IPC 通过 `http://ipc.localhost/` 发送请求，但 CSP `connect-src` 仅配置了 `ipc:` 而未包含 `http://ipc.localhost`，导致所有 IPC 调用（`playlist_get_play_mode`、`skin_list`、`plugin:event|listen` 等）被 CSP 拦截并回退到 `postMessage` 接口。已在 CSP 添加 `http://ipc.localhost`
- **Windows 构建脚本间歇性 panic**：`embed_resource` crate 在调用 `rustc_version::version_meta()` 时触发 Rust std 的 `Command::output` Windows 已知 bug（返回 `code: 0` 但被当作 `Err`），导致 release/debug 构建随机失败。已在 `build.rs` 添加 `catch_unwind` + 5 次重试机制，重试均失败时回退到最小 cfg 保证可编译
- **切歌 metadata 错位**：切歌瞬间前端使用 `fileChanged` 守卫保留旧 metadata，但当新歌异步标签读取在新歌首 tick 前完成时，`file_changed` 与 `metadata_changed` 同时为真会导致后端只发送一次新 metadata，前端守卫却永久丢弃它。简化为 `p.metadata ?? cur.metadata`，依赖后端 `is_current` 校验保证 payload 始终对应当前文件
- **桌面歌词横屏左侧文字截断**：`canvas.measureText` 与 WebView 实际文本渲染宽度存在子像素差异（生产环境字体 hinting/抗锯齿可能让实际宽度略大于测量值），单行模式下 `padH=20` 不足，添加按字号比例缩放的安全余量（`max(8, fontSize * 0.25)`）防止左侧文字被截断

#### 改进

- **桌面歌词 CSS 变量 fallback**：`lyrics-desktop.html` 添加与 `default` 皮肤对齐的 CSS 变量默认值，确保从窗口创建到皮肤 CSS 异步注入完成期间也有正确的视觉表现，避免边框透明、颜色不应用主题的闪烁
- **皮肤同步诊断日志**：主窗口 `applySkin`、`SettingsPanel` 主题切换、桌面歌词 `useSkinCss` 全链路添加结构化日志（`[TTPlayer]` 前缀），便于排查事件送达、监听器注册、CSS 注入各环节故障
- **入口属性位置修正**：将 `windows_subsystem = "windows"` 属性从 `lib.rs` 移至 `main.rs`，符合 Tauri 2 二进制入口约定

#### 重大变更

无

---

### v0.2.0

本次发布聚焦于桌面歌词、迷你模式与播放稳定性的深度优化，涵盖 36 个文件、约 2600 行变更。

#### 新增功能

- **桌面歌词状态记忆**：桌面歌词窗口的开启/关闭状态持久化到本地配置文件，应用重启后自动恢复上次状态
- **桌面歌词横竖屏分别记忆**：横屏与竖屏模式的窗口位置/尺寸分别保存到 `localStorage`，互不覆盖，使用物理坐标（`PhysicalPosition`/`PhysicalSize`）确保多 DPI 环境零误差恢复
- **桌面歌词皮肤主题集成**：文本颜色（正常/高亮/非当前行）、背景、边框、进度条（已播/未播）、控制栏、角落按钮交互态等全面跟随系统皮肤与主题，亮/暗模式实时同步
- **标题超长滚动显示**：主界面歌曲标题超出容器宽度时自动激活平滑横向滚动（canvas `measureText` 测量 + `ResizeObserver` 响应容器变化），速度恒定 ~50px/s，鼠标悬停暂停
- **菜单跟随皮肤主题**：「添加文件」下拉菜单与播放列表播放模式菜单改用 CSS 变量（`--bg-tertiary`、`--border-color`、`--accent-rgb` 等），与系统皮肤/主题保持一致
- **标签即时刷新**：手动编辑并保存歌曲标签后，播放器界面立即刷新元数据显示，无需手动刷新或重启，且不干扰播放状态
- **文件名回退显示**：无标签的音频文件回退显示文件名，并支持滚动动画

#### 修复的问题

- **随机模式标签错位**：快速切歌时旧歌的异步标签读取会覆盖新歌的 `metadata`，现通过后端 `current_file` 校验（`is_current` 检查丢弃非当前文件的标签）保障 `player.metadata()` 始终对应当前文件；前端直接采用 payload 中的 metadata（曾用 `fileChanged` 守卫保留旧值，但当新歌标签读取在新歌首 tick 前完成时会永久丢弃新 metadata，已在 0.2.x 修复）
- **进度条点击回退**：点击进度条跳转后短暂回退到原位置再跳转，根因为后端 50ms 事件推送的旧位置数据覆盖乐观更新，现通过 `seekingTo` 守卫过滤陈旧位置更新
- **迷你模式导致桌面歌词冻结**：切换到迷你模式后桌面歌词窗口无响应且歌词不更新，根因为 `useDesktopLyrics` hook 随 `LyricsPanel` 卸载而 cleanup，已将 hook 提升至 `MainPanel`（`if (miniMode) return` 之前）保持活跃
- **迷你模式切换闪现**：进入/退出迷你模式时短暂闪现旧界面帧，通过在 `hide()` 前设置 `opacity=0` 并等待两次 `requestAnimationFrame` 确保 OS 缓存空白帧
- **迷你模式按钮与拖拽失效**：`setResizable(false)` 在 Tauri 2 中破坏 `data-tauri-drag-region` 并导致布局异常，改用 `minSize == maxSize` 保持窗口不可缩放同时维持可拖拽；`data-tauri-drag-region` 改用 `"deep"` 模式支持子树拖拽；React 状态更新改用 `flushSync` 确保 DOM 提交后再调整窗口尺寸
- **桌面歌词窗口偶发无响应**：锁定轮询产生大量无变化 IPC 调用（50 次/秒）+ 无节流 `lyrics-update`（20Hz）+ 60Hz RAF 空转导致 IPC 拥塞与渲染积压，已通过缓存上次值仅在变化时调用 IPC、`lyrics-update` 节流到 ~8Hz、RAF 收敛后停止循环三项优化解决
- **窗口位置/大小监听器泄漏**：`onMoved`/`onResized` 的 `unlisten` 局部变量模式在 Promise resolve 前卸载时命中 `undefined`，改为 `promise.then(fn => fn())` 模式确保竞态安全
- **切歌后桌面歌词残留**：切换到无歌词歌曲时桌面歌词仍显示上一首内容，现发送空 payload 清空并显示「♪ 暂无歌词 ♪」
- **切歌后歌词面板不重置**：主窗口歌词面板在切歌后未回到顶部，通过 `linesContainerRef` 监听 `currentFile` 变化时重置 `scrollTop = 0`
- **Crossfade panic**：解码线程（非 Tokio 线程）中调用 `tokio::task::spawn_blocking` 导致 "no reactor running" panic，改用 `rt_handle.spawn_blocking` 通过 `Handle` 提交阻塞任务到 Tokio 运行时
- **ID3v2 标签读取失败**：部分文件的 ID3v2 时间戳帧（`TDRC`/`TYER`）含非 ASCII 字符，在默认 `BestAttempt` 模式下导致整个标签读取失败，现使用 `ParsingMode::Relaxed` 丢弃无效字段继续解析
- **应用关闭时桌面歌词状态错误持久化**：`tauri://destroyed` 事件无法区分用户关闭窗口与应用关闭，导致应用关闭时 `visible` 被错误设为 `false`，通过 `isAppClosingRef` 标志区分

#### 性能改进

- **桌面歌词锁定轮询优化**：缓存窗口几何（`outerPosition`/`outerSize`/`scaleFactor`），仅在首次或失效时查询，减少 IPC 调用；缓存 `setIgnoreCursorEvents`/`setCornerHovered` 上次值，仅在变化时调用
- **桌面歌词事件节流**：`lyrics-update` 的 `currentIndex` 变化时强制推送，`progress` 变化时节流到 120ms（~8Hz），避免 20Hz 无节流 `emitTo` 导致桌面窗口 IPC 反序列化与 React 渲染积压
- **桌面歌词 RAF 优化**：逐字动画的 `requestAnimationFrame` 在收敛（`|diff| < 0.03`）后停止循环，`target` 变化时重启，降低暂停/无歌词时的空闲 CPU 占用
- **窗口几何物理坐标恢复**：桌面歌词位置/尺寸使用 `PhysicalPosition`/`PhysicalSize`，避免逻辑坐标在多 DPI 环境下的精度损失

#### 其他变更

- 播放状态文本 `Stereo`/`Mono` 改为中文「立体声」/「单声道」
- 主界面歌曲标题最大显示宽度从 200px 缩短至 140px，为进度条与控制按钮留出更多空间，艺术家名同步对齐
- 应用图标资源更新
- 迷你模式窗口位置持久化到 `localStorage`（key: `ttplayer:mini-mode-pos`），重启后恢复

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

## 联系方式

- 仓库地址：[https://github.com/ttplayer-next/ttplayer-next](https://github.com/ttplayer-next/ttplayer-next)
- Issue 反馈：[https://github.com/ttplayer-next/ttplayer-next/issues](https://github.com/ttplayer-next/ttplayer-next/issues)

---

<p align="center">
  如果本项目对您有帮助，欢迎 Star ⭐ 支持！
</p>
