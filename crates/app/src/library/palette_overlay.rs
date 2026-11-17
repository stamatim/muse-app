//! ⌘K command palette overlay.

use gpui_kit::component::command::{Command, CommandGroup, CommandItem};
use gpui_kit::component::{ActiveTheme as _, WindowExt as _};
use gpui_kit::{
    div, px, Context, InteractiveElement as _, IntoElement, ParentElement as _,
    StatefulInteractiveElement as _, Styled as _, TestSupportExt as _, Window,
};

use crate::library::LibraryApp;
use crate::palette::{build_palette_commands, PaletteGroup};
use crate::space;

impl LibraryApp {
    pub(crate) fn toggle_palette(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.palette_open {
            self.close_palette(window, cx);
        } else {
            self.open_palette(window, cx);
        }
    }

    pub(crate) fn open_palette(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.palette_open = true;
        let state = self.command_state.clone();
        state.update(cx, |state, cx| {
            state.set_query("", window, cx);
            state.focus(window, cx);
        });
        cx.notify();
    }

    pub(crate) fn close_palette(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.palette_open {
            return;
        }
        self.palette_open = false;
        window.close_dialog(cx);
        self.focus_handle.focus(window, cx);
        cx.notify();
    }

    pub(crate) fn render_palette(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let commands = self.palette_commands();
        let mut palette = Command::new(&self.command_state)
            .placeholder("Type a command or search...")
            .w(px(480.))
            .max_h(px(420.));
        for group in PaletteGroup::order() {
            let items: Vec<CommandItem> = commands
                .iter()
                .filter(|command| command.group == group && command.enabled)
                .map(|command| {
                    let mut keywords = vec![
                        command.group.as_str().to_string(),
                        command.id.as_str().to_string(),
                    ];
                    keywords.extend(command.keywords.iter().map(|word| (*word).to_string()));
                    if let Some(hint) = command.hint {
                        keywords.push(hint.to_string());
                    }
                    CommandItem::new()
                        .label(command.title.clone())
                        .keywords(keywords)
                        .action(command.id.boxed_action())
                })
                .collect();
            if items.is_empty() {
                continue;
            }
            palette = palette.group(CommandGroup::new().label(group.as_str()).items(items));
        }
        let owner = cx.weak_entity();
        palette = palette
            .on_confirm({
                let owner = owner.clone();
                move |_, window, cx| {
                    let _ = owner.update(cx, |this, cx| this.close_palette(window, cx));
                }
            })
            .on_cancel({
                let owner = owner.clone();
                move |window, cx| {
                    let _ = owner.update(cx, |this, cx| this.close_palette(window, cx));
                }
            });

        div()
            .id("command-palette-backdrop")
            .test_support()
            .absolute()
            .inset_0()
            .flex()
            .items_start()
            .justify_center()
            .pt(px(80.))
            .bg(cx.theme().background.opacity(0.55))
            .on_mouse_down(
                gpui_kit::MouseButton::Left,
                cx.listener(|this, _, window, cx| {
                    this.close_palette(window, cx);
                }),
            )
            .child(
                div()
                    .id("command-palette")
                    .test_support()
                    .aria_label("Command palette")
                    .rounded(px(space::RADIUS_LG))
                    .border_1()
                    .border_color(cx.theme().border)
                    .bg(cx.theme().popover)
                    .shadow_lg()
                    .on_mouse_down(gpui_kit::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation();
                    })
                    .child(palette),
            )
    }

    pub(crate) fn palette_commands(&self) -> Vec<crate::palette::PaletteCommand> {
        build_palette_commands(self.palette_context())
    }
}
