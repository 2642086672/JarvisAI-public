//! 把内置核心的 stdout/stderr 转发到应用日志文件。
//!
//! 为什么必须读：`Stdio::piped()` 的管道容量在 Windows 上只有几 KB。父进程不读
//! 时，子进程写满缓冲区就会**阻塞在 write() 上** —— uvicorn 的访问日志足以在几
//! 分钟内填满它，于是「核心莫名其妙卡住」而退出码一切正常。这是个只在真实使用
//! 中才会出现的死法。
//!
//! 写入位置：`$JARVIS_DESKTOP_HOME/logs/desktop.log`（默认
//! `~/.jarvis-desktop/logs/desktop.log`），与 daemon 自己的日志同目录。绝不写进
//! 仓库，也绝不写进临时目录 —— 用户报障时要能找到它。

use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{ChildStderr, ChildStdout};
use std::sync::{Arc, Mutex};
use std::thread;

/// 单个日志文件的软上限。超过就轮转一次（`desktop.log` → `desktop.log.1`）。
/// 无界增长会把用户的磁盘填满，而这只是启动日志。
const MAX_BYTES: u64 = 4 * 1024 * 1024;

/// 共享的日志写入器。两个转发线程 + 主进程都会写，所以内部加锁。
#[derive(Clone)]
pub struct LogSink {
    inner: Arc<Mutex<File>>,
    path: PathBuf,
}

impl LogSink {
    /// 打开（或创建）日志文件；父目录不存在时逐层创建。
    pub fn open(home: &std::path::Path) -> std::io::Result<Self> {
        let dir = home.join("logs");
        std::fs::create_dir_all(&dir)?;
        let path = dir.join("desktop.log");
        rotate_if_needed(&path, MAX_BYTES);
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        Ok(Self {
            inner: Arc::new(Mutex::new(file)),
            path,
        })
    }

    pub fn path(&self) -> &std::path::Path {
        &self.path
    }

    pub fn line(&self, stream: &str, message: &str) {
        if let Ok(mut file) = self.inner.lock() {
            // 不写时间戳：daemon 自己的每一行都带时间；这里的行是打包事故的
            // 原始证据，多一层时间反而更容易对不上。
            let _ = writeln!(file, "[{stream}] {message}");
            let _ = file.flush();
        }
    }
}

fn rotate_if_needed(path: &std::path::Path, limit: u64) {
    let Ok(meta) = std::fs::metadata(path) else {
        return;
    };
    if meta.len() < limit {
        return;
    }
    let backup = path.with_extension("log.1");
    let _ = std::fs::rename(path, backup);
}

/// 起两个后台线程把子进程的两条输出流接到日志上。
///
/// 线程是分离的（detached）：核心退出时管道关闭，`lines()` 返回 EOF，线程自己
/// 结束。不需要 join，也不会泄漏 —— 它们唯一的资源是那个 `BufReader`。
pub fn forward(sink: LogSink, stdout: Option<ChildStdout>, stderr: Option<ChildStderr>) {
    if let Some(stream) = stdout {
        let sink = sink.clone();
        thread::spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                sink.line("core", &line);
            }
        });
    }
    if let Some(stream) = stderr {
        let sink = sink.clone();
        thread::spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                sink.line("core!", &line);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_each_line_with_its_stream_tag() {
        let dir = std::env::temp_dir().join(format!("jarvis-log-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let sink = LogSink::open(&dir).expect("log file");
        sink.line("core", "uvicorn running");
        sink.line("core!", "traceback");
        let text = std::fs::read_to_string(sink.path()).expect("readable");
        assert!(text.contains("[core] uvicorn running"), "{text}");
        assert!(text.contains("[core!] traceback"), "{text}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotates_when_the_file_exceeds_the_limit() {
        let dir = std::env::temp_dir().join(format!("jarvis-rotate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("desktop.log");
        std::fs::write(&path, vec![b'x'; (MAX_BYTES + 1) as usize]).unwrap();
        rotate_if_needed(&path, MAX_BYTES);
        assert!(!path.exists(), "the oversized file should have been moved");
        assert!(path.with_extension("log.1").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
