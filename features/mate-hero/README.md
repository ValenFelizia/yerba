# mate-hero

Puts a steaming mate above the **New thread** heading, with a new phrase each time you come back to it.

By [ValenFelizia](https://github.com/ValenFelizia).

<img src="screenshots/hero.png" width="440" alt="New thread hero with a steaming mate above the heading The kettle's on. What should Aurora get today?">

## What changes

- The mate shows above the heading with a project and above the one without a project.
- The heading takes one of six phrases, such as "Water's ready. What are we building in Aurora?". It stays put while you type, pick a project or go straight to another new thread, and changes when you come back to **New thread** later.
- Each phrase keeps a shorter form for the stacked layout on narrow windows, and the project picker still sits inline in the sentence when there is room.
- On windows less than 672 px tall the mate hides, so it never reaches the header. It does not show on **Add a project to start** or on the triage hero.
- With `prefers-reduced-motion` there is no steam.

There is nothing to configure.

## How it's built

It changes a few lines of T3 Code's `DraftHeroProjectHeading.tsx` and `DraftHeroHeadline.tsx`. The phrases and selection live in [`files/apps/web/src/yerba/mate-hero`](files/apps/web/src/yerba/mate-hero); the mate drawing is shared with `mate-thinking` in `shared/`. The screenshot uses an invented project name.
