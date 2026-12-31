# Grand View: design rules

These rules are for the guest website (`src/pages/public`, `Navbar`, `Footer`). The staff system (`src/pages/pms`) uses the same colours and fonts, with its own rules at the end.

## The idea

The hotel like a photo you can move in, seen against the Entoto hills at the hour it really is in Addis Ababa.
Every window is one of the 32 rooms. Choosing a room type opens those curtains and puts the lamps on.
The hotel is the one loud thing. Everything around it stays quiet.

## Colours (Tailwind names)

| Name | Hex | Used for |
|---|---|---|
| `pine` | #24423a | Main buttons, links, footer. The eucalyptus on Entoto |
| `pine-dark` | #162c26 | Button hover, footer ground |
| `ink` | #14211d | Text |
| `moss` | #55645e | Secondary text (5.9:1 on white) |
| `mist` | #eef2f0 | Quiet page areas, never cream |
| `line` | #d5ddd9 | Hairlines and field borders |
| `lamp` | #e8b454 | Lit windows. One small accent, never for text on white |
| `madder` | #8f2f38 | Only inside the woven border |

## Type

- `font-display`: Marcellus, one weight, for headings. It reads like lettering on a building. Never bold or italic.
- `font-body`: Hanken Grotesk for everything else. Body 16 or 17px, line height 1.6, at most 68 characters a line.
- Sizes: 14, 16, 18, 22, 30, 44, 64. Sentence case. No small capital labels above headings.

## Shape

- Photos have square corners and go to the edge of their column. Controls have 3px corners. No shadows except on panels that float over the picture.
- Every photo goes through `Picture` or `Photo` (`src/lib/photos.tsx`), which pick the smallest file for the screen and show a blurred preview at once. To add or replace photos, put the originals in a folder and run `npm run photos -- <folder>`. Only the first photo of a page gets `first`.
- Text is left aligned. Sections are separated by space, not by boxes. Lists use hairlines.
- The woven border (`.tilet`) marks the top of the footer and nothing else on the page.

## Movement

- One opening: the hotel's lights come on floor by floor while the shuttle arrives.
- After that things move only when the visitor scrolls, drags, chooses or opens something.
- Movement comes from light and time, not from text sliding in. The headline comes on word by word like windows. Photos open
  like shutters. One clock tells the hour in both ways, and "Play the day" runs it. The shuttle drives its road once and the
  hotel lights up. After booking, the windows of that room type come on.
- Everything is in `src/lib/motion.tsx` and the "Movement" part of `src/index.css`. No animation library.
- Loading shows a small hotel whose windows light up, or a sheen over the shape of what is coming.
- The staff system moves quickly (about 0.3 s) and only to show what changed: a card slides to its new place, a number counts
  to its new value, the menu mark slides to the page that opened.
- With "reduce motion" switched on, everything is simply there.

## The 3D pictures

- Light, shadows and surroundings are calculated once in Blender and stored as pictures (`scripts/3d`). The website only shows
  them, so it stays quick on phones. No lights or shadows are calculated in the browser.
- Everything has its real size and a real material. Free (CC0) models and materials are listed in `scripts/3d/credits.json`.
- The picture is of an example building. Pages that show it say that the real building may look different.
- Things move like in life: curtains slide, leaves sway, lamps glow up, the shuttle brakes. Nothing floats, spins or bounces.
- White text over the evening and night pictures lies on `.sky-shade`. Measure the contrast on the real picture: 4.5 to 1 or more.
- Phones get pictures of half the size. Without 3D, a picture of the evening takes its place.

## Staff system

The same hotel, seen from behind the desk. People work in it all day, so it is calm, dense and quick.

- The one drawing is the hotel on the dashboard (`HotelBoard`): a window for each room, lit when a guest is in. Everything
  else is lists and hairlines.
- `lamp` means that somebody is in: the window, the room card, the badge and the bar in the room calendar. Never use it for a warning.
- One filled `pine` button for the main action of a page, card or window. The others have an outline.
- Marcellus only for the title of a page or window. Numbers, prices and room numbers use Hanken Grotesk, because 0 and 1 look
  like letters in Marcellus.
- More tokens: `ink-soft` for text that supports, `edge` for the border of fields and buttons, `lamp-ink` for text on lamp light.
- Panels have 6px corners and a `line` border without a shadow. Fields and buttons have 4px corners.
- States use `StatusBadge`: a dot, a word in sentence case and a colour that means the same on every page.
- Phones and tablets have a bar at the bottom with the four pages that the role uses most. Windows come up from the bottom.
  Buttons are at least 40px high there. The smallest text is 12px.

## Never

1. Gold on black, one italic word in a headline, or a row of identical cards with icons.
2. Claims, reviews or ratings that the hotel cannot show to be true.
3. Text inside the 3D canvas that is not also on the page.
