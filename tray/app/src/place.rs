//! Where the panel goes. Everything here is in physical pixels.

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Area {
    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    pub fn center(&self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }
}

/// The panel's top left corner: beside `icon`, on the side away from the nearest edge of the
/// screen, and `gap` inside the work area.
///
/// The icon can also be inside the work area, when the taskbar hides itself or the icon is in
/// the overflow window.
pub fn place(icon: Area, (width, height): (f64, f64), work: Area, gap: f64) -> (f64, f64) {
    let (x, y) = icon.center();
    let centered = (x - width / 2.0, y - height / 2.0);
    let edges = [
        (
            work.bottom() - y,
            (centered.0, icon.y.min(work.bottom()) - gap - height),
        ),
        (y - work.y, (centered.0, icon.bottom().max(work.y) + gap)),
        (
            work.right() - x,
            (icon.x.min(work.right()) - gap - width, centered.1),
        ),
        (x - work.x, (icon.right().max(work.x) + gap, centered.1)),
    ];
    let (_, (x, y)) = edges
        .into_iter()
        .min_by(|(a, _), (b, _)| a.total_cmp(b))
        .expect("a screen has four edges");
    (
        x.min(work.right() - gap - width).max(work.x + gap),
        y.min(work.bottom() - gap - height).max(work.y + gap),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn area(x: f64, y: f64, width: f64, height: f64) -> Area {
        Area {
            x,
            y,
            width,
            height,
        }
    }

    /// The other taskbar edges are hard to try by hand: Windows 11 only offers the bottom one.
    #[test]
    fn stays_beside_the_icon_on_every_taskbar_edge() {
        let size = (345.0, 500.0);
        let cases = [
            // bottom, near the right corner
            (
                area(1800.0, 1040.0, 24.0, 40.0),
                area(0.0, 0.0, 1920.0, 1040.0),
                (1567.0, 532.0),
            ),
            // bottom, icon in the overflow window
            (
                area(1500.0, 960.0, 40.0, 40.0),
                area(0.0, 0.0, 1920.0, 1040.0),
                (1347.5, 452.0),
            ),
            // top
            (
                area(1500.0, 0.0, 24.0, 40.0),
                area(0.0, 40.0, 1920.0, 1040.0),
                (1339.5, 48.0),
            ),
            // right
            (
                area(1860.0, 1000.0, 60.0, 24.0),
                area(0.0, 0.0, 1860.0, 1080.0),
                (1507.0, 572.0),
            ),
            // left, on a screen to the left of the main one
            (
                area(-1920.0, 1000.0, 60.0, 24.0),
                area(-1860.0, 0.0, 1860.0, 1080.0),
                (-1852.0, 572.0),
            ),
        ];
        for (icon, work, expected) in cases {
            assert_eq!(place(icon, size, work, 8.0), expected, "{icon:?}");
        }
    }
}
