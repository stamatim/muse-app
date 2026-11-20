//! In-app toasts matching gpuix events (success / info 4s, errors sticky).
//!
//! Kit `Notification` autohide is a boolean (5s default), so success/info use
//! autohide and errors do not. Placement is bottom-right like gpuix.

use gpui_kit::component::notification::Notification;
use gpui_kit::component::WindowExt as _;
use gpui_kit::{Anchor, Window};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToastKind {
    Success,
    Info,
    Error,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Toast {
    pub kind: ToastKind,
    pub title: String,
    pub detail: Option<String>,
    pub undo: bool,
}

impl Toast {
    pub fn success(title: impl Into<String>) -> Self {
        Self {
            kind: ToastKind::Success,
            title: title.into(),
            detail: None,
            undo: false,
        }
    }

    pub fn info(title: impl Into<String>) -> Self {
        Self {
            kind: ToastKind::Info,
            title: title.into(),
            detail: None,
            undo: false,
        }
    }

    pub fn error(title: impl Into<String>) -> Self {
        Self {
            kind: ToastKind::Error,
            title: title.into(),
            detail: None,
            undo: false,
        }
    }

    pub fn detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }

    pub fn with_undo(mut self) -> Self {
        self.undo = true;
        self
    }

    pub fn status_line(&self) -> String {
        match &self.detail {
            Some(detail) if !detail.is_empty() => format!("{} · {detail}", self.title),
            _ => self.title.clone(),
        }
    }

    pub fn push(self, window: &mut Window, cx: &mut gpui_kit::App) {
        let sticky = self.kind == ToastKind::Error || self.undo;
        let mut note = match self.kind {
            ToastKind::Success => Notification::success(&self.title),
            ToastKind::Info => Notification::info(&self.title),
            ToastKind::Error => Notification::error(&self.title),
        }
        .placement(Anchor::BottomRight)
        .autohide(!sticky);
        if let Some(detail) = &self.detail {
            note = note.title(&self.title).message(detail);
        }
        window.push_notification(note, cx);
    }
}
