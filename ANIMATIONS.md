# Animations

Every animation has a number. The same number is in a comment beside the code
that runs it, so searching for `ANIM-10` finds both.

## Rules

- Movement uses `transform`, `translate` and `opacity`. The exceptions are panels that
  open, close or change what is in them, which animate their height, and the Live button
  on the Earth page, which animates its width.
- Durations and easings come from the tokens in `styles/base.css`:
  `--motion-fast` 140ms, `--motion-normal` 220ms, `--motion-slow` 360ms and
  `--motion-emphasis` 520ms.
- Delays between items in a list are capped, so a long list is not slower than a
  short one.
- Nothing waits for an animation. Buttons and keys work while things are moving.
- `prefers-reduced-motion` turns all of it off. State still changes, at once.

Movement between two renders, such as a card sliding to a new place in the list,
is in `js/motion.js`. The Earth page has more of them in `js/earth-motion.js`, and the
charts on the stats page are in `js/charts.js`. Everything else is in
`styles/components.css`, or in `styles/history.css` and `styles/earth.css` for those
pages.

## Catalog

| # | What moves | When |
|---|---|---|
| ANIM-01 | Startup screen: a light crosses the title, then the title moves to its place in the header | First load in a tab |
| ANIM-02 | Sections of the page rise in, one after another | The startup screen ends |
| ANIM-03 | Launch cards rise in, and cards further down wait until they are scrolled to | First load, Load more, Show all |
| ANIM-04 | Card lifts | Hover |
| ANIM-05 | Card photo zooms slightly | Hover |
| ANIM-06 | Card settles | Press |
| ANIM-07 | Featured mission content steps in, and the frame stays still | The featured mission changes |
| ANIM-08 | Countdown written as text beats once | It changes |
| ANIM-09 | Countdown frame glows | Less than an hour to launch |
| ANIM-10 | Tab highlight slides from the old tab to the new one | A tab is chosen |
| ANIM-11 | Overview tile lifts with a light wash of its color | Hover |
| ANIM-12 | Numbers count to their new value, and bars grow or shrink to their new length | The view changes, or About this data opens |
| ANIM-13 | Insight figures follow one another in | Mission insights opens |
| ANIM-14 | A band of light crosses the button | Hover |
| ANIM-15 | Button settles | Press |
| ANIM-16 | Star turns a notch and fills with gold, short rays leave it, green spreads across the button and Save rolls over to Saved. Removing plays it backwards without the rays | A mission is saved or removed |
| ANIM-17 | Saved card slides out, then the rest close the gap | A saved mission is removed |
| ANIM-18 | Notification timer, which pauses while the notification is hovered or focused | A notification is showing |
| ANIM-19 | Card flashes twice | Random mission picks it |
| ANIM-20 | Dialog scales and fades in, and leaves faster | A dialog opens or closes |
| ANIM-21 | Drawer slides in from the edge and back out | The saved drawer opens or closes |
| ANIM-22 | Placeholder blocks shimmer | The first load has nothing saved to show, or the Earth page is waiting for its lists |
| ANIM-24 | Star background with an occasional shooting star | Always |
| ANIM-25 | Search suggestions type and delete themselves | The search box is empty and not in use |
| ANIM-26 | Filter menu opens from its button, or up from the bottom on a phone | A menu opens or closes |
| ANIM-27 | New value slides up into its filter button | A filter changes |
| ANIM-28 | Cards still in the list slide to their new place, and new ones fade in | A filter, tab or sort changes |
| ANIM-29 | Countdown digits roll, and only the digits that changed | Every second |
| ANIM-31 | Debug data button pulses | Debug data is loading |
| ANIM-32 | Notification rises in and fades out | A notification appears or leaves |
| ANIM-33 | Dialog content follows the dialog in, a step behind | A dialog opens |
| ANIM-34 | Highlight slides to the chosen half | Providers and Countries, Next and Recent, or the speeds on the Earth page are switched |
| ANIM-35 | Color choices unfold under a provider | A provider is opened in Provider colors |
| ANIM-36 | Filter count pops | The count changes |
| ANIM-37 | Photo fades in | It finishes loading |
| ANIM-39 | Year bars grow and shrink to their new height | The history page loads, or a filter changes |
| ANIM-40 | Columns and the line move to their new values, one year after another | The stats page loads, or a filter or split changes |
| ANIM-41 | A ring leaves the next launch site | The globe is showing |
| ANIM-42 | The card opens by its height, what is in it steps in, and the launch list moves to make room | A satellite or launch is picked on the globe, closed or replaced, or the flight numbers appear |
| ANIM-43 | One list leaves to the side and the other comes in from the other side, a row at a time | Next or Recent is chosen |
| ANIM-44 | Panels, time bar and zoom buttons come in from their own edge | The Earth page opens |
| ANIM-45 | Launches step in, or slide to their new place | They arrive or are updated |
| ANIM-46 | The dot of a group fills or empties, and the counts run to their new value. Hide all and Show all go down the list | Satellites arrive, or a group is shown or hidden |
| ANIM-47 | Search results take the place of the groups, and move up as the search narrows | A satellite is searched for |
| ANIM-48 | Digits roll, and only the ones that changed | The clock and the countdowns on the Earth page tick |
| ANIM-49 | The clock, the slider, the satellites and the daylight run through the time in between, and the button takes its new width | Back to live |
| ANIM-50 | The open panel drops away, the next one comes up, and one highlight slides between the tabs | A panel is opened on a phone |
| ANIM-51 | Marks grow into their place and shrink away again. Zoomed far out they all fade, except the one that is picked | Launch sites and names appear on the globe or leave it |
| ANIM-52 | A ring closes in on the satellite and its orbit draws itself. The orbit fades when the card is closed | A satellite is picked |
| ANIM-53 | The name fades in and out | The pointer is over a satellite |
| ANIM-54 | The text opens by its height and the arrow turns | About this page on the Earth page or the year table on the stats page is opened or closed |
| ANIM-55 | Buttons, groups and launches give a little | Press |
| ANIM-56 | A ring leaves the green dot | The clock is live |

ANIM-23, ANIM-30 and ANIM-38 are no longer used.

## Startup screen

1. A script in the `<head>` hides the page before the first paint, so the page does
   not flash before the startup screen.
2. The title appears and a light crosses it while the data loads. The letters are
   always painted, and only the highlight moves.
3. The screen stays for at least three seconds and until the data is ready. It
   never waits longer than nine seconds.
4. The title moves to its place in the header and the page comes in behind it.

It plays once per tab. It is skipped for reduced motion and for shared mission
links, and a click or a key press ends it.

## Countdown

Each digit is its own cell. A tick rewrites only the digits that changed, and all of
them share one layout pass, so a page with every launch open still keeps time.
Screen readers get a single text copy that is not announced every second.

## The globe

The globe is drawn by `js/globe.js`, not with CSS. It turns slowly until it is touched,
carries on when it is let go mid-spin, and flies to what is picked. With reduced motion
it does none of that: it stays still and jumps straight to the place. Satellites keep
moving, because their position is the information.

It draws 20 times a second while nothing but the satellites moves, every frame while
something else does, and not at all in a hidden tab.

## Long lists

Only cards on or near the screen are animated when the list changes. With 495
launches showing, that is about a dozen cards.
