//! Move a file, including across volumes.
//!
//! A crash leaves the bytes at the old path or at the final new path.
//! The source is removed only after the destination name exists.
//! Never overwrites an existing destination.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::error::DomainError;
use crate::fs as muse_fs;

pub trait RelocateIo {
    fn mkdir(&self, path: &Path) -> Result<(), DomainError>;
    fn rename(&self, from: &Path, to: &Path) -> Result<(), DomainError>;
    fn copy_file(&self, from: &Path, to: &Path) -> Result<(), DomainError>;
    fn rm(&self, path: &Path) -> Result<(), DomainError>;
}

pub struct StdRelocateIo;

impl RelocateIo for StdRelocateIo {
    fn mkdir(&self, path: &Path) -> Result<(), DomainError> {
        muse_fs::mkdirp(path)
    }

    fn rename(&self, from: &Path, to: &Path) -> Result<(), DomainError> {
        fs::rename(from, to).map_err(|cause| move_err(from, to, cause.to_string()))
    }

    fn copy_file(&self, from: &Path, to: &Path) -> Result<(), DomainError> {
        fs::copy(from, to)
            .map(|_| ())
            .map_err(|cause| move_err(from, to, cause.to_string()))
    }

    fn rm(&self, path: &Path) -> Result<(), DomainError> {
        fs::remove_file(path).map_err(|cause| DomainError::FileIo {
            op: "remove",
            path: path.display().to_string(),
            cause: cause.to_string(),
        })
    }
}

fn move_err(from: &Path, to: &Path, cause: String) -> DomainError {
    DomainError::FileMoveFailed {
        from: from.display().to_string(),
        to: to.display().to_string(),
        cause,
    }
}

fn is_exdev(error: &DomainError) -> bool {
    match error {
        DomainError::FileMoveFailed { cause, .. } | DomainError::FileIo { cause, .. } => {
            cause.contains("EXDEV")
                || cause.contains("cross-device")
                || cause.contains("Cross-device")
        }
        DomainError::Io(err) => is_cross_device(err),
        _ => false,
    }
}

fn is_cross_device(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::CrossesDevices || err.raw_os_error() == Some(libc::EXDEV)
}

/// Move `from` to `to`. Refuses to overwrite an existing destination.
pub fn relocate_file(from: impl AsRef<Path>, to: impl AsRef<Path>) -> Result<(), DomainError> {
    relocate_file_with(from.as_ref(), to.as_ref(), &StdRelocateIo)
}

pub fn relocate_file_with(from: &Path, to: &Path, io: &dyn RelocateIo) -> Result<(), DomainError> {
    if from == to {
        return Ok(());
    }
    if to.exists() {
        return Err(DomainError::DestinationExists {
            path: to.display().to_string(),
        });
    }
    if let Some(parent) = to.parent() {
        io.mkdir(parent)?;
    }
    match io.rename(from, to) {
        Ok(()) => return Ok(()),
        Err(error) if is_exdev(&error) => {}
        Err(error) => return Err(error),
    }

    let partial = partial_path(to);
    if let Err(error) = copy_then_publish(from, to, &partial, io) {
        let _ = io.rm(&partial);
        return Err(error);
    }
    io.rm(from)?;
    Ok(())
}

fn copy_then_publish(
    from: &Path,
    to: &Path,
    partial: &Path,
    io: &dyn RelocateIo,
) -> Result<(), DomainError> {
    io.copy_file(from, partial)?;
    if to.exists() {
        let _ = io.rm(partial);
        return Err(DomainError::DestinationExists {
            path: to.display().to_string(),
        });
    }
    io.rename(partial, to)
}

fn partial_path(to: &Path) -> PathBuf {
    let pid = std::process::id();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let name = to
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("file");
    to.with_file_name(format!("{name}.{pid}.{now}.muse-partial"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn rename_move_on_the_same_volume() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("a.wav");
        let to = dir.path().join("b.wav");
        std::fs::write(&from, "audio-bytes").unwrap();
        relocate_file(&from, &to).unwrap();
        assert!(!from.exists());
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "audio-bytes");
    }

    #[test]
    fn refuses_to_overwrite_an_existing_destination() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("a.wav");
        let to = dir.path().join("b.wav");
        std::fs::write(&from, "source").unwrap();
        std::fs::write(&to, "keep-me").unwrap();
        let err = relocate_file(&from, &to).unwrap_err();
        assert!(matches!(err, DomainError::DestinationExists { .. }));
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "source");
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "keep-me");
    }

    struct ScriptedIo {
        events: Mutex<Vec<String>>,
        exdev_from: String,
        fail_copy: bool,
        fail_publish: bool,
    }

    impl RelocateIo for ScriptedIo {
        fn mkdir(&self, _path: &Path) -> Result<(), DomainError> {
            Ok(())
        }

        fn rename(&self, from: &Path, to: &Path) -> Result<(), DomainError> {
            self.events.lock().unwrap().push(format!(
                "rename {} -> {}",
                from.display(),
                to.display()
            ));
            if from.to_string_lossy() == self.exdev_from {
                return Err(DomainError::FileMoveFailed {
                    from: from.display().to_string(),
                    to: to.display().to_string(),
                    cause: "EXDEV".into(),
                });
            }
            if self.fail_publish {
                return Err(DomainError::FileMoveFailed {
                    from: from.display().to_string(),
                    to: to.display().to_string(),
                    cause: "rename failed".into(),
                });
            }
            Ok(())
        }

        fn copy_file(&self, from: &Path, to: &Path) -> Result<(), DomainError> {
            self.events.lock().unwrap().push(format!(
                "copy {} -> {}",
                from.display(),
                to.display()
            ));
            if self.fail_copy {
                return Err(DomainError::FileMoveFailed {
                    from: from.display().to_string(),
                    to: to.display().to_string(),
                    cause: "disk full".into(),
                });
            }
            Ok(())
        }

        fn rm(&self, path: &Path) -> Result<(), DomainError> {
            self.events
                .lock()
                .unwrap()
                .push(format!("rm {}", path.display()));
            Ok(())
        }
    }

    #[test]
    fn cross_device_move_publishes_destination_before_removing_source() {
        let io = ScriptedIo {
            events: Mutex::new(Vec::new()),
            exdev_from: "/src/a.wav".into(),
            fail_copy: false,
            fail_publish: false,
        };
        relocate_file_with(Path::new("/src/a.wav"), Path::new("/dst/a.wav"), &io).unwrap();
        let events = io.events.lock().unwrap().clone();
        let dest_rename = events
            .iter()
            .position(|event| event.starts_with("rename ") && event.ends_with(" -> /dst/a.wav"))
            .unwrap();
        let source_rm = events
            .iter()
            .position(|event| event == "rm /src/a.wav")
            .unwrap();
        assert!(events
            .iter()
            .any(|event| event.starts_with("copy /src/a.wav")));
        assert!(source_rm > dest_rename);
    }

    #[test]
    fn a_failed_cross_device_copy_leaves_the_source_in_place() {
        let io = ScriptedIo {
            events: Mutex::new(Vec::new()),
            exdev_from: "/src/a.wav".into(),
            fail_copy: true,
            fail_publish: false,
        };
        let err =
            relocate_file_with(Path::new("/src/a.wav"), Path::new("/dst/a.wav"), &io).unwrap_err();
        assert!(err.to_string().contains("disk full"));
        let events = io.events.lock().unwrap().clone();
        assert!(!events.iter().any(|event| event == "rm /src/a.wav"));
    }
}
