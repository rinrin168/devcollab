# DevCollab design system

Direction: **Wet window** (option 2, chosen because the founder asked for the more professional one).
This file is the source of truth. Every later step reads it, and nothing gets invented outside it.

## Brand & thesis

- **Name:** DevCollab. One word, capital D and C. No logo exists, so the name set in the display face is the wordmark.
- **Type of site:** Developer Tool / SaaS.
- **Thesis:** The ticket already knows about the pull request.
- **Positioning:** A shared board for small dev teams, where every task shows the code behind it.
- **The problem:** the context switching tax. Work is split across trackers, chat and source control, so people keep asking which task is in progress and whether the PR is ready.
- **Core workflow:** plan a task on the board, link its branch or pull request, everyone sees where it stands.
- **The scene:** ten to six on a wet Thursday, in a rented room above a bicycle repair shop. Four developers share one long table with a scratched green cutting mat. Rain on a grey-blue window, a task lamp just switched on. A pull request merges, the ticket moves from In review to Done, and nobody has to ask. Someone is reaching for their coat.
- **Feeling:** calm, exact, finished on time.

## Audience & the one job

- **Primary:** leads of small software teams who assign work and need to see progress.
- **Secondary:** developers on those teams, student project groups, freelancers working with clients.
- **The one job:** start a workspace. Everything else on the page supports that action or goes.

## Palette (OKLCH, named roles)

| Role | Name | Value | Use |
|---|---|---|---|
| `bg` | Rain light | `oklch(0.88 0.022 235)` | Page background |
| `surface` | Clear pane | `oklch(0.94 0.012 235)` | Board, tickets, text on accent |
| `line` | Wet glass | `oklch(0.72 0.03 238)` | Dividers and decoration only |
| `quiet` | Wet road | `oklch(0.44 0.035 240)` | Secondary text |
| `ink` | Slate roof | `oklch(0.27 0.035 245)` | Text, focus rings |
| `accent` | Bike reflector | `oklch(0.5 0.19 27)` | The one saturated colour |

Contrast, calculated:

| Pair | Ratio |
|---|---|
| `ink` on `bg` | 10.5:1 |
| `ink` on `surface` | 12.6:1 |
| `quiet` on `bg` | 5.4:1 |
| `accent` on `bg` | 4.6:1 |
| `surface` on `accent` | 5.6:1 |

- `line` is 1.7:1 on `bg`. Never use it for text or as the only edge of a control.
- `quiet` and `accent` are slightly darker than in `design-preview.html`, to pass 4.5:1.
- Accent goes on the primary action, the reflector line, and one accented word per caption. Nowhere else.
- Red never means "error" or "overdue" on this page. It means "linked".
- OKLCH only. Never pure `#000` or `#fff`. Neutrals stay between hue 235 and 245.
- Light theme only.

## Type

- **Display:** Hedvig Letters Serif, 400. Fallback Georgia, serif.
- **Body:** Hanken Grotesk, 400 and 600. Fallback Segoe UI, sans-serif.
- **Utility:** Spline Sans Mono, 400. Fallback Consolas, monospace.

| Step | Size | Line height | Face |
|---|---|---|---|
| Thesis | `clamp(2.75rem, min(7vw, 11svh), 6rem)` | 1.04 | Display, tracking -0.02em |
| Section heading | `clamp(2rem, 4vw, 3.25rem)` | 1.1 | Display, tracking -0.015em |
| Row heading | `1.5rem` | 1.25 | Display |
| Lede | `clamp(1.125rem, 1.5vw, 1.375rem)` | 1.5 | Body |
| Body | `1.0625rem` | 1.6 | Body |
| Utility | `0.8125rem` | 1.5 | Utility |

**Do:** let the serif carry size, not weight. Keep body text under 62 characters a line. Use the utility face for real identifiers: ticket numbers, branch names, times, eyebrows.

**Don't:** fake a bold Hedvig (it ships in one weight), set paragraphs in mono, italicise one word of a heading for effect, or add a fourth face.

## Layout & spacing

- 12 columns on desktop, 4 on mobile. Max width `84rem`. Gutter `clamp(1.25rem, 4vw, 4rem)`.
- Spacing steps in rem: 0.5, 1, 1.5, 2.5, 4, 6.5, 10. Sections use 6.5 to 10, and content inside a group uses 0.5 to 1.5.
- Left-aligned and asymmetric. Text usually holds 5 to 7 columns, and the empty side is deliberate.
- Corners are square, or 2px on tickets and buttons. No drop shadows. Depth comes from `surface` on `bg`.
- Breakpoints at 900px and 600px. No horizontal scrolling at 320px.

## Signature element

**The reflector line.** One continuous 2px red line that leaves a ticket, travels across the page and arrives at its pull request. It is the thesis drawn literally.

- In the hero it connects ticket DC-142 to its pull request. When it lands, the ticket moves from In review to Done.
- It turns only at right angles with a small radius, like a route on a map.
- One line on the page. It may reappear further down as the same line continuing, never as decoration.
- On mobile it runs vertically.

## Motion

**Structural** (style chosen in Step 2: **Smooth & premium**)
- Soft hero parallax and Lenis inertia scrolling, desktop only.
- The reflector line draws once and the ticket moves. This is the hero's moment and it is visible before the first scroll.
- Sections reveal with one shared, quiet move.
- Easing `cubic-bezier(0.22, 1, 0.36, 1)`. 200ms for interface, 700 to 1100ms for the hero.

**Polish** (built in Step 5)
- Film grain, ink-tinted, 7% opacity. It moves on desktop only and is still elsewhere.
- Magnetic primary action in the hero and closing section, desktop only.
- GSAP reveals, one shared move. The process line draws with the scroll and its stops light as the line arrives.
- Hero content rises in once on load. The nav returns as a blurred, 88% opaque bar once the hero has gone.
- Hover: team rows step 6px right, links get a thicker underline, buttons turn `ink`.
- **Removed: the custom cursor.** Its red dot matched the ends of the reflector line and competed with it. Red means "linked", so the pointer does not get to be red.
- GSAP 3.15.1 and Lenis 1.3.32 load from jsDelivr, pinned with integrity hashes. If they fail, the page is complete without them.

**Restraint rule:** the motion budget goes to the reflector line. If anything else gets noticed first, cut it. Step 5 ended by removing the cursor.

Under `prefers-reduced-motion` the line is already drawn, the ticket is already in Done, and nothing moves. Content is never hidden waiting for a script.

## Components

- **Primary button:** `accent` fill, `surface` text, Body 600, 2px corners, at least 48px tall. Label: "Start a workspace".
- **Text link:** `ink`, underlined, 0.2em offset. Hover thickens the underline.
- **Ticket:** `surface` fill, utility ID, body title, assignee initials. No coloured side stripe.
- **Pull request:** `surface` fill, branch name in utility, state in words.
- **Board:** To do, In progress, In review, Done. Names only, no colour coding.
- **Eyebrow:** utility face, `quiet`, one per section, 1 to 3 words.
- **Focus:** 3px `ink` outline, 3px offset, on everything interactive.

## Copy rules

- Voice: plain, developer-focused, dry, a little understated.
- Sentence case everywhere except the mono utility. No em dashes.
- Headlines short. Captions 3 to 5 words with one accented word.
- Every claim is specific and checkable. No feature lists, no restated headings.
- Banned words: seamless, supercharge, all-in-one, effortless, ship faster, 10x, luxury, premium, experience, journey, synergy.
- **Launch honesty:** the brief puts GitHub integration after the core MVP, and real-time updates start with task and notification events only. The page may not describe either as live until it is.
- **Status, confirmed by the founder on Dec 26, 2026:** GitHub linking will not be live at launch. The site is worded as early access: "The board comes first, and GitHub linking follows." The hero board is captioned as a preview. No dates are promised. When linking ships, change the hero eyebrow, lede, secondary link, hero caption, step 2 and the meta description.
- **Proof honesty:** no invented customer numbers, logos or reviews. Reviews come from real people who agreed to be quoted. There are none yet, so the block was removed for launch. Add it back only with real quotes.

## Assets plan

One look for all of it: late-afternoon rain light from a window on the left, grey-blue and slate, one small red object per frame, natural grain, 35mm to 50mm lens feel. Generated in Step 4 from prompts and saved to `assets/`.

**Shared style line, appended to every image prompt:** Late afternoon rain light from a large window on the left, soft and directional, no direct sun. Muted palette of pale grey-blue, slate and dark blue-grey, with one small deep red object as the only saturated colour. Natural film grain, gentle contrast, true-to-life texture, documentary photograph on 35mm film, 40mm lens feel.

| Slot | File | Look | Source |
|---|---|---|---|
| Hero | Built in HTML and SVG | Board, ticket, reflector line, pull request | Code |
| The room | `assets/room.jpg` | Long table by a rainy window, board on a monitor, people seen from behind or side-on | Generated |
| The handoff | `assets/handoff.jpg` | Reaching for a coat at the end of the day, red bike light in frame | Generated |
| Workflow detail | `assets/workflow.jpg` | Close view of the green cutting mat, a notebook and keyboard | Generated |
| Favicon | `assets/favicon.svg` | Two tickets joined by a line, `ink` and `bg` | Drawn |

Aspect ratios: room 3:2, workflow 3:4, handoff 4:5. On screens under 900px, workflow and handoff crop to 4:3, so keep the subject central.

Page spine: hero, problem and origin story, how it works, proof by team type, start, footer.

## Conversion essentials

- "Start a workspace" in the nav, the hero and the closing section, always with the same words.
- One line under the hero button that lowers friction. It must be true, so confirm pricing and sign-up terms first.
- One secondary link at most: "See how linking will work".
- Footer with contact and repo links, written the same way everywhere. Details still needed from the founder.
- "Start a workspace" opens `/signup`. "Log in" sits quietly beside it, and is hidden on phones, where the sign-up page links to it.

## The app

Same palette, type and copy rules as the landing page, with less drama: no grain, no scroll motion, no photographs.

- **Layers:** the app sits on `surface`, columns and grouped fields on `bg`, and anything you read or type into on `paper`, `oklch(0.985 0.005 235)`. Depth comes from these three steps, never from shadows.
- **Sidebar:** `ink`, 15.5rem, on screens over 900px. It holds the workspace, its projects, People, Settings and the account. The current place is filled with `surface`. On smaller screens it becomes a bar on top. Secondary text on `ink` uses `line`, at about 6:1.
- **Outside a workspace** (log in, sign up, account) there is one `paper` panel, centred on `bg`.

- **Red** marks the one main action on a screen. It is never used for errors, overdue dates or deleting. Those are said in words, in ink, at weight 600.
- **Buttons:** one filled red button per screen. Everything else is outlined in ink or an underlined text button. Deleting asks for a second click, or for the name to be typed when it takes more than one task with it.
- **Board:** columns are `bg` panels that fill the height of the screen. Each has its name, a count, and an ink ring that fills up from To do to Done. Cards are `paper`, 2px corners, no shadow, with an outline on hover. An empty column says what it is for.
- **Linked code** is said in words on cards ("Pull request 12 merged") and listed under Code in the task. Pull requests come first, then branches, then commits.
- **Initials** sit in square ink tiles. High and urgent priority are outlined words. On phones the columns scroll sideways and the next one always shows its edge.
- **Task panel:** slides in from the right over 320ms, and does not move with reduced motion. Status is also a menu, so nobody has to drag.
- **Ticket numbers** are the only place the mono face appears, apart from initials and short codes.
- **Account screens** (log in, reset, your account) are one narrow column. Changing a password or deleting an account uses an outlined button, and asks for the current password.
- **Messages** appear at the bottom in ink for five seconds and are read out by screen readers.

## Anti-patterns

- The three AI defaults: cream with serif and terracotta, near-black with one acid accent, broadsheet hairlines.
- Linear's dark glow and purple gradients, Jira's corporate blue, Notion's white page with line doodles.
- Gradient text, glassmorphism, identical card grids, big-number hero metric, emoji bullets, Inter as body.
- Fake terminal windows, floating 3D shapes, stock photos of people pointing at screens.
- A second accent. If something needs emphasis, use size or space.
- Drifting into generic tech blue: neutrals stay below 0.04 chroma.

## References

- The scene above is the main reference. The founder supplied no logo, sites or images.
- Rain light on slate roofs, bicycle reflectors, right-angled transit route lines.
- `design-preview.html`, option 2.
- DevCollab project brief, Dec 26, 2026.
