# Design

MySpeckTrainer should feel like an app Apple shipped with the iPhone. The owner chose this on 28 December 2026,
after rejecting three custom directions: Cast iron, Bell colours and Logbook. Don't propose those again.

## System
- **Type:** SF Pro through `-apple-system`, using the iOS text styles (Large Title 34, Title 28/22/20, Body 17, Subhead 15, Footnote 13, Caption 11). Sizes are in `rem` and follow the text size set in iPhone Settings. No other typeface.
- **Numbers:** SF Pro Rounded (`ui-rounded`) for anything lifted, counted or waited on.
- **Colour:** Apple's iOS 26 system colours (HIG, Color, read 28 December 2026). Each has three roles:
  - `--tone-*` for dots, rings and figures
  - `--ink-*` for coloured text
  - `--fill-*` behind white text
- **Days:** squat red, press indigo, hinge orange, pull purple, easy cardio green, intervals teal. Blue is only for links and controls.
- **Surfaces:** grouped background with inset cards, 26px corners. No shadows or gradients on content.
- **Sizes:** laid out by the space available, never by device name. Under 580px wide: one column. From 580px (iPhone Duo opened upright, or closed on its side): one column, with the move beside its sets. From 800px (Duo opened sideways, phone on its side, iPad): two equal pages, so the gap sits on the crease. Nothing you tap or read crosses the middle. In a workout the left page follows the current set while the right page scrolls.
- **Folding:** changing size keeps your place, typed numbers and notes. Safari 27.1 has fold detection behind a developer flag, so the layout does not depend on it.
- **Backup:** a file through the iPhone's own share sheet and file picker, with iCloud Drive as the suggested place. Restoring always shows what will be replaced, and can be undone.
- **Glass:** only on what floats over content: tab bar, top bar, back and timer buttons, rest timer. Thin enough to see colour move behind it, with a lit top edge.
- **Buttons:** capsules, 44px or taller. One filled button per card.
- **Navigation:** large title in the content, small centred title once it scrolls away, chevron-only back button.
- **Motion:** iOS sheet easing, press shrinks to 95%. Everything stops under Reduce Motion.

## Signature
The stick figure doing the actual lift. Today's first move plays on the Today card, with the bell in the day's colour.

## Refusals
- No rows of pills for facts: write them as one line of text.
- No uppercase, letter-spaced labels.
- No glass on cards or lists.

## Rules for changes
- Text must reach 4.5:1 on its own background in light and dark.
- Put new colours and sizes in the variables at the top of `css/style.css`, not in components.
- When an asset changes, bump the version in `index.html`, `sw.js` and `js/app.js`.
