//! Settings view: folders + metadata. Port of gpuix `settings-pane.tsx`.

use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::input::Input;
use gpui_kit::component::switch::Switch;
use gpui_kit::component::{ActiveTheme as _, Disableable as _, Sizable as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    div, px, AppContext as _, Context, FontWeight, Hsla, InteractiveElement as _, IntoElement,
    ParentElement as _, SharedString, StatefulInteractiveElement as _, Styled as _,
    TestSupportExt as _, Window,
};
use muse_domain::{
    add_schema_field, read_schema, remove_schema_field, resolve_settings, KeyNotation, SchemaField,
    SchemaFieldKind, DEFAULT_FILENAME_PATTERN,
};

use crate::host::{folder_pick_hint, pick_folder};
use crate::library::{AppView, LibraryApp};
use crate::space::{self, HIT_TARGET};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SettingsTab {
    Folders,
    Fields,
}

impl LibraryApp {
    pub(crate) fn go_settings(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.view == AppView::Settings {
            return;
        }
        self.commit_library_fields(window, cx);
        self.view = AppView::Settings;
        self.fill_settings_drafts(window, cx);
        self.reload_schema();
        self.refresh_status();
        cx.notify();
    }

    pub(crate) fn fill_settings_drafts(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // Show the vault this session actually opened (CLI/env may differ from
        // settings.json), so Save paths never switches vaults behind your back.
        let vault = path_draft(
            self.opened_vault
                .as_ref()
                .map(|path| path.to_string_lossy())
                .as_deref(),
            self.settings.vault_path.as_deref(),
        );
        let collection = self.settings.collection_path.clone().unwrap_or_default();
        let dj = self.settings.dj_library_path.clone().unwrap_or_default();
        let pattern = self
            .settings
            .filename_pattern
            .clone()
            .unwrap_or_else(|| DEFAULT_FILENAME_PATTERN.into());
        self.settings_vault.update(cx, |input, cx| {
            input.set_value(vault, window, cx);
        });
        self.settings_collection.update(cx, |input, cx| {
            input.set_value(collection, window, cx);
        });
        self.settings_dj.update(cx, |input, cx| {
            input.set_value(dj, window, cx);
        });
        self.settings_filename.update(cx, |input, cx| {
            input.set_value(pattern, window, cx);
        });
    }

    pub(crate) fn reload_schema(&mut self) {
        self.schema = resolve_settings(&self.session_settings())
            .ok()
            .and_then(|resolved| read_schema(&resolved).ok())
            .map(|schema| schema.fields)
            .unwrap_or_default();
    }

    pub fn set_key_notation(
        &mut self,
        notation: KeyNotation,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.key_notation == notation {
            return;
        }
        self.key_notation = notation;
        self.settings.key_notation = Some(notation);
        self.table.update(cx, |table, cx| {
            table.delegate_mut().set_key_notation(notation);
            table.delegate_mut().reload();
            table.refresh(cx);
        });
        if let Some(path) = self.selected_path.clone() {
            let record = self.lookup_track(&path, cx).map(|track| track.record);
            self.fill_inspector(record.as_ref(), window, cx);
        }
        self.persist_settings(cx);
        cx.notify();
    }

    pub(crate) fn save_path_settings(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let vault = nonempty(self.settings_vault.read(cx).value());
        let collection = nonempty(self.settings_collection.read(cx).value());
        let dj = nonempty(self.settings_dj.read(cx).value());
        let pattern = nonempty(self.settings_filename.read(cx).value())
            .or_else(|| Some(DEFAULT_FILENAME_PATTERN.into()));
        let vault_changed = match (&vault, &self.opened_vault) {
            (Some(next), Some(open)) => paths_differ(next, &open.to_string_lossy()),
            (Some(_), None) => true,
            (None, _) => false,
        };
        self.settings.vault_path = vault.clone();
        self.settings.collection_path = collection;
        self.settings.dj_library_path = dj.clone();
        self.settings.filename_pattern = pattern;
        self.dj_available = dj
            .as_deref()
            .map(str::trim)
            .is_some_and(|value| !value.is_empty());
        self.persist_settings(cx);
        if vault_changed {
            self.reopen_vault(window, cx);
        } else {
            self.status = "Saved paths".into();
            cx.notify();
        }
    }

    pub(crate) fn add_schema_field_from_draft(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let key = self.settings_field_key.read(cx).value().trim().to_string();
        if key.is_empty() || self.busy {
            return;
        }
        let label = {
            let label = self
                .settings_field_label
                .read(cx)
                .value()
                .trim()
                .to_string();
            if label.is_empty() {
                key.clone()
            } else {
                label
            }
        };
        let Ok(resolved) = resolve_settings(&self.session_settings()) else {
            self.toast_kit_missing("Custom metadata", window, cx);
            return;
        };
        match add_schema_field(
            &resolved,
            SchemaField {
                key: key.clone(),
                label,
                kind: SchemaFieldKind::String,
            },
        ) {
            Ok(schema) => {
                self.schema = schema.fields;
                self.settings_field_key.update(cx, |input, cx| {
                    input.set_value("", window, cx);
                });
                self.settings_field_label.update(cx, |input, cx| {
                    input.set_value("", window, cx);
                });
                self.remove_ask = None;
                self.status = format!("Added field · {key}").into();
            }
            Err(error) => self.toast_error(error.to_string(), window, cx),
        }
        cx.notify();
    }

    pub(crate) fn confirm_remove_schema_field(
        &mut self,
        key: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Ok(resolved) = resolve_settings(&self.session_settings()) else {
            self.toast_kit_missing("Custom metadata", window, cx);
            return;
        };
        match remove_schema_field(&resolved, &key) {
            Ok(schema) => {
                self.schema = schema.fields;
                self.remove_ask = None;
                self.status = format!("Removed field · {key}").into();
            }
            Err(error) => self.toast_error(error.to_string(), window, cx),
        }
        cx.notify();
    }

    pub(crate) fn browse_folder(
        &mut self,
        which: SettingsPath,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.busy {
            return;
        }
        let prompt = match which {
            SettingsPath::Collection => "Choose collection folder",
            SettingsPath::Dj => "Choose DJ library folder",
        };
        self._browse = Some(cx.spawn_in(window, async move |this, cx| {
            let picked = cx
                .background_spawn(async move { pick_folder(prompt) })
                .await;
            let _ = this.update_in(cx, |this, window, cx| {
                match crate::host::normalize_picked_folder(picked.as_deref()) {
                    Some(path) => {
                        this.pick_hint = None;
                        let input = match which {
                            SettingsPath::Collection => this.settings_collection.clone(),
                            SettingsPath::Dj => this.settings_dj.clone(),
                        };
                        input.update(cx, |input, cx| {
                            input.set_value(path, window, cx);
                        });
                    }
                    None => this.pick_hint = Some(folder_pick_hint().into()),
                }
                cx.notify();
            });
        }));
    }

    pub(crate) fn render_settings(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let tab = self.settings_tab;
        div()
            .id("settings-pane")
            .test_support()
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .min_h_0()
            .px(px(space::SPACE_4))
            .py(px(space::SPACE_4))
            .gap(px(space::GAP_MD))
            .child(
                div()
                    .id("settings-heading")
                    .test_support()
                    .aria_label("Settings")
                    .text_lg()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child("Settings"),
            )
            .child(self.render_settings_tabs(tab, cx))
            .child(match tab {
                SettingsTab::Folders => self.render_folders_tab(cx).into_any_element(),
                SettingsTab::Fields => self.render_fields_tab(cx).into_any_element(),
            })
    }

    fn render_settings_tabs(&self, tab: SettingsTab, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .id("settings-tabs")
            .test_support()
            .flex()
            .gap(px(space::GAP_XS))
            .child(tab_button(
                "settings-tab-folders",
                "Folders",
                tab == SettingsTab::Folders,
                cx,
                |this, _, cx| {
                    this.settings_tab = SettingsTab::Folders;
                    cx.notify();
                },
            ))
            .child(tab_button(
                "settings-tab-fields",
                "Metadata",
                tab == SettingsTab::Fields,
                cx,
                |this, _, cx| {
                    this.settings_tab = SettingsTab::Fields;
                    cx.notify();
                },
            ))
    }

    fn render_folders_tab(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let busy = self.busy;
        div()
            .id("settings-folders")
            .test_support()
            .flex()
            .flex_col()
            .gap(px(space::GAP_MD))
            .child(section_title(
                "Folders",
                "The DJ library can sit anywhere. Custom metadata stays in this vault under .muse/, keyed by identity.",
                cx.theme().muted_foreground,
            ))
            .child(field("Vault", Input::new(&self.settings_vault).id("settings-vault")))
            .child(field(
                "Collection path",
                Input::new(&self.settings_collection).id("settings-collection"),
            ))
            .child(self.browse_button(
                "settings-browse-collection",
                "Browse collection",
                SettingsPath::Collection,
                busy,
                cx,
            ))
            .child(field(
                "DJ library path",
                Input::new(&self.settings_dj).id("settings-dj"),
            ))
            .child(self.browse_button(
                "settings-browse-dj",
                "Browse DJ folder",
                SettingsPath::Dj,
                busy,
                cx,
            ))
            .child(field(
                "Filename pattern",
                Input::new(&self.settings_filename).id("settings-filename"),
            ))
            .children(self.pick_hint.clone().map(|hint| {
                div()
                    .id("settings-pick-hint")
                    .test_support()
                    .aria_label(hint.clone())
                    .text_xs()
                    .text_color(cx.theme().muted_foreground)
                    .child(hint)
            }))
            .child(
                div()
                    .id("settings-save-paths")
                    .test_support()
                    .aria_label("Save paths")
                    .h(px(HIT_TARGET))
                    .px(px(space::SPACE_3))
                    .rounded(px(space::RADIUS_LG))
                    .bg(cx.theme().blue)
                    .text_color(cx.theme().foreground)
                    .flex()
                    .items_center()
                    .justify_center()
                    .when(!busy, |this| {
                        this.cursor_pointer().on_click(cx.listener(|this, _, window, cx| {
                            cx.stop_propagation();
                            this.save_path_settings(window, cx);
                        }))
                    })
                    .when(busy, |this| this.opacity(0.5))
                    .child("Save paths"),
            )
    }

    fn render_fields_tab(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let musical = self.key_notation == KeyNotation::Musical;
        let can_add = !self.settings_field_key.read(cx).value().trim().is_empty() && !self.busy;
        div()
            .id("settings-fields")
            .test_support()
            .flex()
            .flex_col()
            .gap(px(space::GAP_LG))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::GAP_SM))
                    .child(section_title(
                        "Key notation",
                        "The track list and inspector show Camelot (8A) unless you switch to musical (Am).",
                        cx.theme().muted_foreground,
                    ))
                    .child(
                        Switch::new("settings-key-notation")
                            .label("Musical notation")
                            .checked(musical)
                            .color(cx.theme().blue)
                            .on_change(cx.listener(|this, checked, window, cx| {
                                this.set_key_notation(
                                    if *checked {
                                        KeyNotation::Musical
                                    } else {
                                        KeyNotation::Camelot
                                    },
                                    window,
                                    cx,
                                );
                            })),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::GAP_SM))
                    .child(section_title(
                        "Metadata system",
                        "Empty by default. Fields live in the vault under .muse/, keyed by acoustic identity — not beside the wavs.",
                        cx.theme().muted_foreground,
                    ))
                    .children(if self.schema.is_empty() {
                        Some(
                            div()
                                .id("settings-schema-empty")
                                .test_support()
                                .aria_label("No custom fields yet. Add a key and label below, then Add field.")
                                .text_sm()
                                .text_color(cx.theme().muted_foreground)
                                .child("No custom fields yet. Add a key and label below, then Add field."),
                        )
                    } else {
                        None
                    })
                    .children(self.schema.iter().cloned().map(|field| {
                        self.render_schema_row(&field, cx)
                    }))
                    .child(field(
                        "Field key",
                        Input::new(&self.settings_field_key).id("settings-field-key"),
                    ))
                    .child(field(
                        "Field label",
                        Input::new(&self.settings_field_label).id("settings-field-label"),
                    ))
                    .child(
                        Button::new("settings-add-field")
                            .primary()
                            .label("Add field")
                            .disabled(!can_add)
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.add_schema_field_from_draft(window, cx);
                            })),
                    ),
            )
    }

    fn render_schema_row(&self, field: &SchemaField, cx: &mut Context<Self>) -> impl IntoElement {
        let key = field.key.clone();
        let asking = self.remove_ask.as_deref() == Some(key.as_str());
        let label = format!("{} ({})", field.label, field.key);
        div()
            .id(SharedString::from(format!("settings-field-{key}")))
            .test_support()
            .flex()
            .items_center()
            .gap(px(space::GAP_SM))
            .min_h(px(HIT_TARGET))
            .child(div().flex_1().min_w_0().text_sm().child(label))
            .when(asking, |this| {
                let key = key.clone();
                this.child(
                    Button::new(SharedString::from(format!("settings-keep-{key}")))
                        .ghost()
                        .small()
                        .label("Keep field")
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.remove_ask = None;
                            cx.notify();
                        })),
                )
                .child(
                    Button::new(SharedString::from(format!("settings-remove-confirm-{key}")))
                        .danger()
                        .small()
                        .label("Remove field")
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.confirm_remove_schema_field(key.clone(), window, cx);
                        })),
                )
            })
            .when(!asking, |this| {
                this.child(
                    Button::new(SharedString::from(format!("settings-remove-{key}")))
                        .ghost()
                        .small()
                        .label("Remove…")
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.remove_ask = Some(key.clone());
                            cx.notify();
                        })),
                )
            })
    }

    fn browse_button(
        &self,
        id: &'static str,
        label: &'static str,
        which: SettingsPath,
        busy: bool,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        div()
            .id(id)
            .test_support()
            .aria_label(label)
            .h(px(HIT_TARGET))
            .px(px(space::SPACE_3))
            .rounded(px(space::RADIUS_MD))
            .border_1()
            .border_color(cx.theme().border)
            .flex()
            .items_center()
            .justify_end()
            .when(!busy, |this| {
                this.cursor_pointer()
                    .on_click(cx.listener(move |this, _, window, cx| {
                        cx.stop_propagation();
                        this.browse_folder(which, window, cx);
                    }))
            })
            .child(label)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SettingsPath {
    Collection,
    Dj,
}

fn path_draft(draft: Option<&str>, fallback: Option<&str>) -> String {
    draft
        .filter(|value| !value.is_empty())
        .or(fallback)
        .unwrap_or("")
        .to_string()
}

/// True when the two paths differ once trailing slashes are ignored.
fn paths_differ(a: &str, b: &str) -> bool {
    a.trim_end_matches('/') != b.trim_end_matches('/')
}

fn nonempty(value: impl AsRef<str>) -> Option<String> {
    let value = value.as_ref().trim();
    (!value.is_empty()).then(|| value.to_string())
}

fn section_title(title: &'static str, description: &'static str, muted: Hsla) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::GAP_XS))
        .child(div().font_weight(FontWeight::SEMIBOLD).child(title))
        .child(div().text_xs().text_color(muted).child(description))
}

fn field(label: &'static str, input: impl IntoElement) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::GAP_XS))
        .child(div().text_xs().child(label))
        .child(input)
}

fn tab_button(
    id: &'static str,
    label: &'static str,
    active: bool,
    cx: &mut Context<LibraryApp>,
    on_click: impl Fn(&mut LibraryApp, &mut Window, &mut Context<LibraryApp>) + 'static,
) -> impl IntoElement {
    div()
        .id(id)
        .test_support()
        .aria_label(label)
        .h(px(HIT_TARGET))
        .px(px(space::SPACE_3))
        .rounded(px(space::RADIUS_MD))
        .flex()
        .items_center()
        .justify_center()
        .cursor_pointer()
        .bg(if active {
            cx.theme().secondary
        } else {
            cx.theme().background
        })
        .on_click(cx.listener(move |this, _, window, cx| on_click(this, window, cx)))
        .child(label)
}
