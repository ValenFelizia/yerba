//! What the tray icon shows for each state. The artwork is in `tray/icons`.

use yerba_tray_core::PanelState;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Icon {
    Attention,
    Done,
    Working,
    Idle,
    /// There is nothing live to show: T3 Code is closed, or the app cannot read it.
    Closed,
}

macro_rules! png {
    ($name:literal) => {
        (
            $name,
            [
                include_bytes!(concat!("../../icons/png/", $name, "-16.png")).as_slice(),
                include_bytes!(concat!("../../icons/png/", $name, "-24.png")),
                include_bytes!(concat!("../../icons/png/", $name, "-32.png")),
                include_bytes!(concat!("../../icons/png/", $name, "-48.png")),
            ],
        )
    };
}

/// In the order of `png!`.
const SIZES: [f64; 4] = [16.0, 24.0, 32.0, 48.0];

/// Trays draw icons at 16 px on Windows and at up to 24 px on Linux desktops.
const TRAY_SIZE: f64 = if cfg!(windows) { 16.0 } else { 24.0 };

impl Icon {
    pub fn of(state: &PanelState) -> Self {
        match state {
            PanelState::Live { counts, .. } if counts.attention > 0 => Self::Attention,
            PanelState::Live { counts, .. } if counts.done > 0 => Self::Done,
            PanelState::Live { counts, .. } if counts.working > 0 => Self::Working,
            PanelState::Live { .. } => Self::Idle,
            PanelState::Closed | PanelState::Connecting | PanelState::Error { .. } => Self::Closed,
        }
    }

    /// The name and the PNG for a display scale. Only `Working` has more than one frame.
    pub fn png(self, frame: usize, scale: f64) -> (&'static str, &'static [u8]) {
        let (name, sizes) = match self {
            Self::Attention => png!("attention"),
            Self::Done => png!("done"),
            Self::Working => match frame % 4 {
                0 => png!("working-1"),
                1 => png!("working-2"),
                2 => png!("working-3"),
                _ => png!("working-4"),
            },
            Self::Idle => png!("idle"),
            Self::Closed => png!("closed"),
        };
        let size = SIZES
            .iter()
            .position(|size| *size >= TRAY_SIZE * scale)
            .unwrap_or(SIZES.len() - 1);
        (name, sizes[size])
    }
}

pub fn tooltip(state: &PanelState) -> String {
    match state {
        PanelState::Closed => "T3 Code is closed".into(),
        PanelState::Connecting => "Connecting to T3 Code…".into(),
        PanelState::Error { .. } => "Can't read T3 Code. Click for details.".into(),
        PanelState::Live { counts, .. } => {
            let parts: Vec<_> = [
                (counts.attention, "need you"),
                (counts.done, "done"),
                (counts.working, "working"),
            ]
            .into_iter()
            .filter(|(count, _)| *count > 0)
            .map(|(count, word)| format!("{count} {word}"))
            .collect();
            if parts.is_empty() {
                "T3 Code: all quiet".into()
            } else {
                format!("T3 Code: {}", parts.join(", "))
            }
        }
    }
}
