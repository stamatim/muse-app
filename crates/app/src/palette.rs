//! Command-palette catalog. Port of `apps/desktop/src/command-palette.ts`.

use crate::actions::*;
use crate::track_actions::TrackActionId;
use gpui_kit::Action;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PaletteGroup {
    Go,
    Library,
    Playback,
    Track,
}

impl PaletteGroup {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Go => "Go",
            Self::Library => "Library",
            Self::Playback => "Playback",
            Self::Track => "Track",
        }
    }

    pub fn order() -> [Self; 4] {
        [Self::Go, Self::Library, Self::Playback, Self::Track]
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PaletteId {
    GoInbox,
    GoCollection,
    GoDj,
    GoCold,
    GoSettings,
    LibRebuild,
    LibIdentify,
    LibCancel,
    PlayToggle,
    ToggleInspector,
    ToggleNowPlaying,
    QueueNext,
    QueuePrev,
    QueueShuffle,
    QueueRepeat,
    QueueClear,
    TrackPlay,
    TrackPlayNext,
    TrackAddQueue,
    TrackReveal,
    TrackCopy,
    TrackIdentify,
    TrackProcess,
    TrackDjOn,
    TrackDjOff,
    TrackCold,
    TrackTrash,
}

impl PaletteId {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::GoInbox => "go-inbox",
            Self::GoCollection => "go-collection",
            Self::GoDj => "go-dj",
            Self::GoCold => "go-cold",
            Self::GoSettings => "go-settings",
            Self::LibRebuild => "lib-rebuild",
            Self::LibIdentify => "lib-identify",
            Self::LibCancel => "lib-cancel",
            Self::PlayToggle => "play-toggle",
            Self::ToggleInspector => "toggle-inspector",
            Self::ToggleNowPlaying => "toggle-now-playing",
            Self::QueueNext => "queue-next",
            Self::QueuePrev => "queue-prev",
            Self::QueueShuffle => "queue-shuffle",
            Self::QueueRepeat => "queue-repeat",
            Self::QueueClear => "queue-clear",
            Self::TrackPlay => "track-play",
            Self::TrackPlayNext => "track-play-next",
            Self::TrackAddQueue => "track-add-queue",
            Self::TrackReveal => "track-reveal",
            Self::TrackCopy => "track-copy",
            Self::TrackIdentify => "track-identify",
            Self::TrackProcess => "track-process",
            Self::TrackDjOn => "track-dj-on",
            Self::TrackDjOff => "track-dj-off",
            Self::TrackCold => "track-cold",
            Self::TrackTrash => "track-trash",
        }
    }

    pub fn boxed_action(self) -> Box<dyn Action> {
        match self {
            Self::GoInbox => Box::new(GoInbox),
            Self::GoCollection => Box::new(GoCollection),
            Self::GoDj => Box::new(GoDj),
            Self::GoCold => Box::new(GoCold),
            Self::GoSettings => Box::new(OpenSettings),
            Self::LibRebuild => Box::new(RebuildIndex),
            Self::LibIdentify => Box::new(IdentifyInbox),
            Self::LibCancel => Box::new(CancelJob),
            Self::PlayToggle => Box::new(PlayToggle),
            Self::ToggleInspector => Box::new(ToggleInspector),
            Self::ToggleNowPlaying => Box::new(ToggleQueue),
            Self::QueueNext => Box::new(QueueNext),
            Self::QueuePrev => Box::new(QueuePrev),
            Self::QueueShuffle => Box::new(QueueShuffle),
            Self::QueueRepeat => Box::new(QueueRepeat),
            Self::QueueClear => Box::new(QueueClear),
            Self::TrackPlay => Box::new(TrackPlay),
            Self::TrackPlayNext => Box::new(TrackPlayNext),
            Self::TrackAddQueue => Box::new(TrackAddQueue),
            Self::TrackReveal => Box::new(TrackReveal),
            Self::TrackCopy => Box::new(TrackCopyPath),
            Self::TrackIdentify => Box::new(TrackIdentify),
            Self::TrackProcess => Box::new(TrackProcess),
            Self::TrackDjOn => Box::new(TrackDjOn),
            Self::TrackDjOff => Box::new(TrackDjOff),
            Self::TrackCold => Box::new(TrackCold),
            Self::TrackTrash => Box::new(TrackTrash),
        }
    }

    #[allow(dead_code)]
    pub fn track_action(self) -> Option<TrackActionId> {
        Some(match self {
            Self::TrackPlay => TrackActionId::Play,
            Self::TrackPlayNext => TrackActionId::PlayNext,
            Self::TrackAddQueue => TrackActionId::AddQueue,
            Self::TrackReveal => TrackActionId::Reveal,
            Self::TrackCopy => TrackActionId::CopyPath,
            Self::TrackIdentify => TrackActionId::Identify,
            Self::TrackProcess => TrackActionId::Process,
            Self::TrackDjOn => TrackActionId::DjOn,
            Self::TrackDjOff => TrackActionId::DjOff,
            Self::TrackCold => TrackActionId::Cold,
            Self::TrackTrash => TrackActionId::Trash,
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PaletteCommand {
    pub id: PaletteId,
    pub group: PaletteGroup,
    pub title: String,
    pub hint: Option<&'static str>,
    pub keywords: &'static [&'static str],
    pub enabled: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PaletteContext {
    pub has_session: bool,
    pub busy: bool,
    pub inspector_open: bool,
    pub playing: bool,
    pub shuffle: bool,
    pub inbox_count: i64,
    pub selected_count: usize,
    pub selected_playable: bool,
    pub can_queue: bool,
    pub can_process: bool,
    pub can_dj_on: bool,
    pub can_dj_off: bool,
    pub can_cold: bool,
}

#[allow(dead_code)]
pub fn matches_query(command: &PaletteCommand, query: &str) -> bool {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return true;
    }
    let mut hay = String::new();
    hay.push_str(&command.title);
    hay.push(' ');
    hay.push_str(command.group.as_str());
    hay.push(' ');
    if let Some(hint) = command.hint {
        hay.push_str(hint);
        hay.push(' ');
    }
    for keyword in command.keywords {
        hay.push_str(keyword);
        hay.push(' ');
    }
    let hay = hay.to_lowercase();
    q.split_whitespace().all(|token| hay.contains(token))
}

#[allow(dead_code)]
pub fn filter_commands<'a>(commands: &'a [PaletteCommand], query: &str) -> Vec<&'a PaletteCommand> {
    commands
        .iter()
        .filter(|command| command.enabled && matches_query(command, query))
        .collect()
}

pub fn build_palette_commands(ctx: PaletteContext) -> Vec<PaletteCommand> {
    vec![
        cmd(
            PaletteId::GoInbox,
            PaletteGroup::Go,
            "Inbox",
            None,
            &["room", "queue"],
            true,
        ),
        cmd(
            PaletteId::GoCollection,
            PaletteGroup::Go,
            "Collection",
            None,
            &["room", "library"],
            true,
        ),
        cmd(
            PaletteId::GoDj,
            PaletteGroup::Go,
            "DJ library",
            None,
            &["room", "rekordbox"],
            true,
        ),
        cmd(
            PaletteId::GoCold,
            PaletteGroup::Go,
            "Cold storage",
            None,
            &["room", "losers"],
            true,
        ),
        cmd(
            PaletteId::GoSettings,
            PaletteGroup::Go,
            "Settings",
            None,
            &["folders", "fields"],
            true,
        ),
        cmd(
            PaletteId::LibRebuild,
            PaletteGroup::Library,
            "Rebuild index",
            None,
            &["scan"],
            ctx.has_session && !ctx.busy,
        ),
        cmd(
            PaletteId::LibIdentify,
            PaletteGroup::Library,
            "Identify inbox",
            None,
            &["keepers"],
            ctx.has_session && !ctx.busy && ctx.inbox_count > 0,
        ),
        cmd(
            PaletteId::LibCancel,
            PaletteGroup::Library,
            "Cancel job",
            None,
            &["stop", "abort"],
            ctx.busy,
        ),
        cmd(
            PaletteId::PlayToggle,
            PaletteGroup::Playback,
            if ctx.playing { "Pause" } else { "Play" },
            None,
            &["space"],
            true,
        ),
        cmd(
            PaletteId::ToggleInspector,
            PaletteGroup::Playback,
            if ctx.inspector_open {
                "Hide inspector"
            } else {
                "Show inspector"
            },
            Some("⌘I"),
            &["metadata", "panel"],
            true,
        ),
        cmd(
            PaletteId::ToggleNowPlaying,
            PaletteGroup::Playback,
            "Now playing",
            None,
            &["cover", "visualizer", "expand", "queue"],
            ctx.has_session,
        ),
        cmd(
            PaletteId::QueueNext,
            PaletteGroup::Playback,
            "Next track",
            Some("⌘→"),
            &["skip", "queue"],
            true,
        ),
        cmd(
            PaletteId::QueuePrev,
            PaletteGroup::Playback,
            "Previous track",
            Some("⌘←"),
            &["skip", "queue"],
            true,
        ),
        cmd(
            PaletteId::QueueShuffle,
            PaletteGroup::Playback,
            if ctx.shuffle {
                "Turn shuffle off"
            } else {
                "Turn shuffle on"
            },
            None,
            &["random"],
            true,
        ),
        cmd(
            PaletteId::QueueRepeat,
            PaletteGroup::Playback,
            "Cycle repeat",
            None,
            &["loop"],
            true,
        ),
        cmd(
            PaletteId::QueueClear,
            PaletteGroup::Playback,
            "Clear queue",
            None,
            &["next"],
            true,
        ),
        cmd(
            PaletteId::TrackPlay,
            PaletteGroup::Track,
            "Play selected",
            None,
            &[],
            ctx.selected_playable,
        ),
        cmd(
            PaletteId::TrackPlayNext,
            PaletteGroup::Track,
            "Play next",
            None,
            &[],
            ctx.can_queue,
        ),
        cmd(
            PaletteId::TrackAddQueue,
            PaletteGroup::Track,
            "Add to queue",
            None,
            &[],
            ctx.can_queue,
        ),
        cmd(
            PaletteId::TrackReveal,
            PaletteGroup::Track,
            "Reveal in Finder",
            None,
            &[],
            ctx.selected_count == 1,
        ),
        cmd(
            PaletteId::TrackCopy,
            PaletteGroup::Track,
            "Copy path",
            None,
            &[],
            ctx.selected_count == 1,
        ),
        cmd(
            PaletteId::TrackIdentify,
            PaletteGroup::Track,
            "Identify selected",
            None,
            &[],
            ctx.has_session && ctx.selected_count > 0 && !ctx.busy,
        ),
        cmd(
            PaletteId::TrackProcess,
            PaletteGroup::Track,
            "Mark processed",
            None,
            &[],
            ctx.can_process && !ctx.busy,
        ),
        cmd(
            PaletteId::TrackDjOn,
            PaletteGroup::Track,
            "Add to DJ library",
            None,
            &[],
            ctx.can_dj_on && !ctx.busy,
        ),
        cmd(
            PaletteId::TrackDjOff,
            PaletteGroup::Track,
            "Remove from DJ library",
            None,
            &[],
            ctx.can_dj_off && !ctx.busy,
        ),
        cmd(
            PaletteId::TrackCold,
            PaletteGroup::Track,
            "Move to cold storage",
            None,
            &[],
            ctx.can_cold && !ctx.busy,
        ),
        cmd(
            PaletteId::TrackTrash,
            PaletteGroup::Track,
            "Move to Trash…",
            None,
            &[],
            ctx.selected_count > 0 && !ctx.busy,
        ),
    ]
}

fn cmd(
    id: PaletteId,
    group: PaletteGroup,
    title: impl Into<String>,
    hint: Option<&'static str>,
    keywords: &'static [&'static str],
    enabled: bool,
) -> PaletteCommand {
    PaletteCommand {
        id,
        group,
        title: title.into(),
        hint,
        keywords,
        enabled,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> PaletteContext {
        PaletteContext {
            has_session: true,
            busy: false,
            inspector_open: true,
            playing: false,
            shuffle: false,
            inbox_count: 2,
            selected_count: 1,
            selected_playable: true,
            can_queue: true,
            can_process: true,
            can_dj_on: false,
            can_dj_off: false,
            can_cold: true,
        }
    }

    #[test]
    fn catalog_ids_match_gpuix() {
        let commands = build_palette_commands(ctx());
        let ids: Vec<_> = commands.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "go-inbox",
                "go-collection",
                "go-dj",
                "go-cold",
                "go-settings",
                "lib-rebuild",
                "lib-identify",
                "lib-cancel",
                "play-toggle",
                "toggle-inspector",
                "toggle-now-playing",
                "queue-next",
                "queue-prev",
                "queue-shuffle",
                "queue-repeat",
                "queue-clear",
                "track-play",
                "track-play-next",
                "track-add-queue",
                "track-reveal",
                "track-copy",
                "track-identify",
                "track-process",
                "track-dj-on",
                "track-dj-off",
                "track-cold",
                "track-trash",
            ]
        );
    }

    #[test]
    fn filter_drops_disabled_and_requires_every_token() {
        let commands = build_palette_commands(ctx());
        assert!(filter_commands(&commands, "cancel").is_empty());
        let hits = filter_commands(&commands, "dj library");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, PaletteId::GoDj);
        let play = filter_commands(&commands, "play");
        assert!(play.iter().any(|c| c.id == PaletteId::PlayToggle));
        assert!(play.iter().any(|c| c.id == PaletteId::TrackPlay));
    }

    #[test]
    fn play_title_follows_playback() {
        let mut playing = ctx();
        playing.playing = true;
        let titles: Vec<_> = build_palette_commands(playing)
            .into_iter()
            .filter(|c| c.id == PaletteId::PlayToggle)
            .map(|c| c.title)
            .collect();
        assert_eq!(titles, ["Pause"]);
    }
}
