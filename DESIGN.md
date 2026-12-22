# Design

The owner chose brutalist glass over a living koi pond: frosted cards with hard black outlines and unblurred drop shadows, light blue water, swimming fish, one violet accent, and strong green, red and amber for answers. This is the owner's explicit choice and overrides the "plain page background" rule in `AGENTS.md`. Tokens live in `src/app/globals.css` and use `light-dark()`, so both themes change together.

## Pond
- Code: `src/lib/pond/` (`school.ts` swimming, `shaders.ts` and `draw.ts` drawing, `run.ts` loop, taps and quality). Fish come from the owner's own wallpaper project
- Water is light blue. Light is the default theme on every device; dark (deep blue water) is only ever picked by hand
- Two lily leaves float at opposite sides. Fish pass under them. Keep it at two
- Keep the light water clearly blue: thin sunlight lines, no white patches, fish in full colour
- Tap a fish: it bolts, then swims back to where it was. Taps on controls never count
- Speed comes first. `run.ts` watches the real frame time and steps down: fewer pixels, half the frames, then cards without blur (`data-glass="solid"`)
- While a test runs (`data-calm` on the page), the pond draws 30 pictures a second and cards are nearly solid with no blur, so the device is free for the card being answered
- The fish can be paused from the top bar, and hold still for people who ask for reduced motion

## Glass and edges
- `Card` is glass. Use `strong` where people read a lot (questions, answers)
- Outline 2 px `edge`, hard drop 5 px on cards and 3 px on buttons. Buttons sink into their drop when pressed. Leave 20 px between stacked cards
- Bars at the bottom float as glass cards with water around them, never a full-width slab
- Text straight on the water needs `on-water`. Small text belongs inside a card
- Never add `-webkit-backdrop-filter` by hand: the build then drops the standard one and Chrome shows no blur

## Colour
| Token | Use |
| --- | --- |
| `accent` | The one primary button per screen, chosen answers, the active tab |
| `good` / `bad` | Correct and incorrect only, always with an icon or a word |
| `warn` | Marked for review, needs checking, timer running low |
| `ink`, `ink2`, `ink3` | Text, from strongest to quietest |
| `bg`, `card`, `well` | Page, card, and sunken controls |

`-ink` versions are for text, `-soft` versions for fills.

## Type and shape
- Archivo 800, slightly wide, for headings. Figtree for text, Mukta for Hindi, body 16 px at 1.5
- Cards radius 16, controls 10 to 12
- Touch targets 44 px or more. The main action sits in a bar at the bottom, in thumb reach

## Motion
- Home headline: words rise in, then the file type flips through once and rests on "question paper". It never loops. In light mode it sits on an ink block with a violet edge, never a violet block, so it does not look like a button. In dark mode it has no block: light text with a thick violet underline
- Question cards slide in the direction of travel
- Correct: the option fills green and the tick draws. Incorrect: it fills red with one short shake, then the correct option shows. The shake is the only non-spring motion
- Score ring draws and digits roll. Confetti only for a high score
- Reduced motion removes slides, shake and confetti. Colours, icons and words stay

## Copy
Say "correct" and "incorrect". Buttons name the action. Follow the copy rules in `AGENTS.md`.
