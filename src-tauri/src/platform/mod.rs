//! Platform-specific integrations that have no Tauri plugin equivalent.
//!
//! 阶段 1.2/1.3: SMTC (System Media Transport Controls) 与任务栏缩略图按钮
//! 均在此目录实现，Windows 之外的平台提供空实现以保证跨平台可编译。

#[cfg(windows)]
pub mod smtc;
#[cfg(windows)]
pub mod taskbar;
