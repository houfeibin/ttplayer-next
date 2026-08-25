# 歌词服务迁移 M7 收尾计划

> 完成 lyrics-service-migration-plan.md 中 M7 的剩余工作：文档更新 + 增强 LRC 持久化 + 最终验证。

---

## 一、当前状态分析

M1-M6 已全部完成，M7 的集成测试（`crates/tt-core/tests/lyrics_integration.rs`，11 个测试）也已就绪。源码中已无任何 52vmy/token 残留（Grep 确认仅计划文档中还有历史引用）。

**剩余工作**：
1. `project_memory.md` 仍保留 6 条旧的 52vmy/token 硬约束（第 4-9 行），需替换为新架构约束
2. `lrcfile_to_string()`（parser.rs:293-318）序列化时丢弃 `words` 字段，导致在线获取的逐字歌词保存到本地后丢失时序
3. 计划文件验证清单未勾选

---

## 二、变更清单

### 2.1 更新 project_memory.md（必做）

**文件**：`c:\Users\houfe\.trae-cn\memory\projects\-d-ttplayer-next\project_memory.md`

**删除**（Hard Constraints 第 4-9 行，共 6 条）：
- Only use https://api.52vmy.cn as the lyrics service provider; other providers are disabled
- Lyrics service integration must follow two-step API flow: first call without 'n' parameter to get list, then call with 'n' parameter to get specific lyrics
- User must manually fill valid token in app settings before lyrics lookup can be called
- Token must be persisted and automatically loaded after being filled once
- Token format validation is required, allowing only letters, numbers, underscores, and hyphens
- Clear error messages must be shown and lyrics lookup blocked when token is not filled or invalid

**新增**（Hard Constraints 区块，替换上述 6 条）：
- Lyrics service supports dual-source providers: NetEase (weapi direct connection to music.163.com) and QQ Music (musicu.fcg direct connection to u.y.qq.com), with failover search
- NetEase lyrics retrieval uses weapi encryption (AES-128-CBC double-layer + textbook RSA), endpoint `music.163.com/weapi/*`
- QQ Music verbatim lyrics use 3-stage DES-EDE2 decryption (decrypt K1 → encrypt K2 → decrypt K3) + zlib inflate; trailing non-8-byte payloads pass through with debug log
- Authentication uses per-provider Cookie (netease / qqmusic), supporting anonymous access for public content
- Cookie persistence file: `~/.config/ttplayer-next/lyrics_cookies.json` (JSON: `{"netease":"...","qqmusic":"..."}`)
- Verbatim lyrics formats: YRC (`[start_ms,dur_ms](offset,dur,0)字`) and QRC (`[start_ms,dur_ms]字(offset,dur)`) are converted to enhanced LRC (`[mm:ss.xx]<mm:ss.xx>word`) by `lrc_convert.rs`, then parsed by `parse_lrc()` into `LrcLine.words: Vec<WordTiming>`
- Enhanced LRC persistence: `lrcfile_to_string()` outputs `<mm:ss.xx>word` tags when `words` is present, preserving verbatim timings when saving online lyrics to disk

**新增**（Engineering Conventions 区块）：
- QQ DES three keys: K1=`!@#)(NHLiuy*$%^&`, K2=`123ZXC!@#)(*$%^&`, K3=`!@#)(*$%^&abcDEF`

### 2.2 增强 LRC 持久化（用户选定）

**文件**：`d:\ttplayer-next\crates\tt-core\src\lyrics\parser.rs`

**修改函数**：`lrcfile_to_string()`（第 293-318 行）

**当前行为**：每行输出 `[mm:ss.xx]text\n`，丢弃 `words` 字段。

**目标行为**：当 `line.words` 为 `Some` 时，输出增强格式 `[mm:ss.xx]<mm:ss.xx>word1<mm:ss.xx>word2\n`；为 `None` 时保持原行为。

**修改后的行序列化逻辑**：
```rust
for line in &lrc.lines {
    let ms = line.time_ms;
    let min = ms / 60_000;
    let sec = (ms % 60_000) / 1_000;
    let cs = (ms % 1_000) / 10;
    out.push_str(&format!("[{:02}:{:02}.{:02}]", min, sec, cs));

    if let Some(ref words) = line.words {
        for word in words {
            let wms = word.time_ms;
            let wmin = wms / 60_000;
            let wsec = (wms % 60_000) / 1_000;
            let wcs = (wms % 1_000) / 10;
            out.push_str(&format!("<{:02}:{:02}.{:02}>{}", wmin, wsec, wcs, word.text));
        }
    } else {
        out.push_str(&line.text);
    }
    out.push('\n');
}
```

**向后兼容性**：`parse_lrc()` 已支持解析 `<mm:ss.xx>` 标签（parser.rs:169-173 调用 `parse_enhanced_words`），旧的标准 LRC 文件（无 `<>` 标签）不受影响。

**新增测试**（parser.rs `#[cfg(test)]` 模块内）：
- `lrcfile_to_string_preserves_word_timings`：构造含 `words` 的 LrcFile → 序列化 → 重新解析 → 验证 `words` 和 `text` 一致
- `lrcfile_to_string_plain_lrc_unchanged`：构造无 `words` 的 LrcFile → 序列化 → 输出仍为标准 `[mm:ss.xx]text` 格式

### 2.3 最终验证（必做）

1. `cargo test -p tt-core` — 全部单元测试 + 集成测试通过（原 70 个 + 新增 2 个 = 72 个）
2. `cargo build` — 全工作区编译无错误
3. `npx tsc --noEmit` — 前端类型检查无错误（确认无回归）

### 2.4 更新计划文件验证清单（必做）

**文件**：`d:\ttplayer-next\.trae\documents\lyrics-service-migration-plan.md`

将第十节验证清单中以下条目的 `[ ]` 改为 `[x]`：
- M4 / M5 / M6 的全部条目
- M7 的 `cargo test -p tt-core` 和 `project_memory.md` 条目
- 同时在 M7 下方新增一条：`[x] M7：增强 LRC 持久化（lrcfile_to_string 保留 words 时序）`

---

## 三、假设与决策

| # | 决策 | 理由 |
|---|------|------|
| 1 | 不创建性能基准测试 | 用户未选择此项；原计划标记为可选 |
| 2 | 内联时间戳格式化而非提取公共函数 | 与现有 `lrcfile_to_string` 风格一致；避免过度抽象 |
| 3 | word 时间戳使用绝对值（从歌曲起点算） | 与 `parse_enhanced_words` 解析逻辑一致；`WordTiming.time_ms` 本就是绝对时间 |
| 4 | 仅更新 project_memory.md，不创建额外文档 | 原计划未要求其他文档；代码内 doc comment 已在 M1-M5 中补齐 |

---

## 四、验证步骤

1. `cargo test -p tt-core` — 预期 72 个测试全部通过
2. `cargo build` — 预期无编译错误、无警告
3. `npx tsc --noEmit` — 预期无类型错误
4. 手动检查 `project_memory.md` 不再包含 "52vmy" 或 "token" 字样
5. 手动检查 `lrcfile_to_string` 输出的增强 LRC 可被 `parse_lrc` 正确回解析
