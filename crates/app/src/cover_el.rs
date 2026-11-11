//! Cover thumbnail: filesystem image, or the existing letter placeholder.

use std::path::Path;

use gpui_kit::{
    div, img, px, FontWeight, Hsla, InteractiveElement as _, IntoElement, ObjectFit,
    ParentElement as _, SharedString, Styled as _, StyledImage as _, TestSupportExt as _,
};

pub fn cover_element(
    src: Option<&Path>,
    size: f32,
    radius: f32,
    placeholder: impl Into<SharedString>,
    id: impl Into<SharedString>,
    placeholder_bg: Hsla,
) -> impl IntoElement {
    let id = id.into();
    let placeholder = placeholder.into();
    if let Some(src) = src {
        div()
            .id(SharedString::from(format!("{id}-image")))
            .test_support()
            .w(px(size))
            .h(px(size))
            .rounded(px(radius))
            .flex_shrink_0()
            .overflow_hidden()
            .child(
                img(src.to_path_buf())
                    .object_fit(ObjectFit::Cover)
                    .w(px(size))
                    .h(px(size)),
            )
            .into_any_element()
    } else {
        div()
            .id(SharedString::from(format!("{id}-placeholder")))
            .test_support()
            .w(px(size))
            .h(px(size))
            .rounded(px(radius))
            .bg(placeholder_bg)
            .flex()
            .flex_shrink_0()
            .items_center()
            .justify_center()
            .font_weight(FontWeight::MEDIUM)
            .child(placeholder)
            .into_any_element()
    }
}
