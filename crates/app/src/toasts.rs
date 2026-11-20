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
}

impl Toast {
    pub fn success(title: impl Into<String>) -> Self {
        Self {
            kind: ToastKind::Success,
            title: title.into(),
            detail: None,
        }
    }

    pub fn info(title: impl Into<String>) -> Self {
        Self {
            kind: ToastKind::Info,
            title: title.into(),
            detail: None,
        }
    }

    pub fn error(title: impl Into<String>) -> Self {
        Self {
            kind: ToastKind::Error,
            title: title.into(),
            detail: None,
        }
    }

    pub fn detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }

    pub fn status_line(&self) -> String {
        match &self.detail {
            Some(detail) if !detail.is_empty() => format!("{} · {detail}", self.title),
            _ => self.title.clone(),
        }
    }

    pub fn push(self, window: &mut Window, cx: &mut gpui_kit::App) {
        let mut note = match self.kind {
            ToastKind::Success => Notification::success(&self.title),
            ToastKind::Info => Notification::info(&self.title),
            ToastKind::Error => Notification::error(&self.title).autohide(false),
        }
        .placement(Anchor::BottomRight);
        if let Some(detail) = &self.detail {
            note = note.title(&self.title).message(detail);
        }
        window.push_notification(note, cx);
    }
}
