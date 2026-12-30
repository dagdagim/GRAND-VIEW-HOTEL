# Grand View public website: design rules

These rules are for the guest website (`src/pages/public`, `Navbar`, `Footer`). The staff system (`src/pages/pms`) keeps its own look.

## The idea

An architect's model of the hotel, seen against the Entoto hills at the hour it really is in Addis Ababa.
Every window is one of the 32 rooms. Choosing a room type lights those windows and slides the rooms out.
The model is the one loud thing. Everything around it stays quiet.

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

- Photos have square corners and go to the edge of their column. Controls have 3px corners. No shadows except on panels that float over the model.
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

## Never

1. Gold on black, one italic word in a headline, or a row of identical cards with icons.
2. Claims, reviews or ratings that the hotel cannot show to be true.
3. Text inside the 3D canvas that is not also on the page.
