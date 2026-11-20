use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use crate::error::DomainError;

/// Cooperative cancel token for identify / ingest / rebuild.
#[derive(Clone, Debug, Default)]
pub struct JobToken {
    cancelled: Arc<AtomicBool>,
}

impl JobToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    pub fn check(&self, job: &str) -> Result<(), DomainError> {
        if self.is_cancelled() {
            Err(DomainError::JobCancelled { job: job.into() })
        } else {
            Ok(())
        }
    }
}

pub fn check_abort(token: Option<&JobToken>, job: &str) -> Result<(), DomainError> {
    match token {
        Some(token) => token.check(job),
        None => Ok(()),
    }
}

pub fn format_cancelled(job: &str, done: Option<usize>, total: Option<usize>) -> String {
    match (done, total) {
        (Some(done), Some(total)) if total > 0 => format!("{job} cancelled · {done}/{total}"),
        _ => format!("{job} cancelled"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_fails_the_next_check() {
        let token = JobToken::new();
        assert!(token.check("Identify").is_ok());
        token.cancel();
        let err = token.check("Identify").unwrap_err();
        assert!(matches!(err, DomainError::JobCancelled { .. }));
        assert_eq!(
            format_cancelled("Identify", Some(2), Some(5)),
            "Identify cancelled · 2/5"
        );
    }
}
