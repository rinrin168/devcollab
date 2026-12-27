# DevCollab design system

Direction: **Clear pane**. It replaced "Wet window" on Dec 27, 2026, when the founder asked for a modern look for the whole site, with references from Mobbin. The story, the copy rules and the red line carry over.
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

| Role | Value | Use |
|---|---|---|
| `paper` | `oklch(0.995 0.002 240)` | Page, main panel, cards, fields |
| `bg` | `oklch(0.965 0.006 240)` | App frame, board columns, quiet sections |
| `wash` | `oklch(0.925 0.011 240)` | Hover, the current place, soft tiles, the stand behind the hero product |
| `line` | `oklch(0.895 0.012 240)` | Hairlines between things, card outlines |
| `edge` | `oklch(0.64 0.025 240)` | Outlines of fields and buttons, about 3:1 |
| `quiet` | `oklch(0.49 0.028 242)` | Secondary text |
| `ink` | `oklch(0.235 0.028 245)` | Text, tiles, focus rings, the closing panel |
| `accent` | `oklch(0.54 0.205 27)` | The one saturated colour |
| `press` | `oklch(0.46 0.18 27)` | The accent button under the pointer |

- Every piece of text passes 4.5:1 against what is behind it. The browser checks measure it.
- `line` is decoration. It is never the only edge of a control: that is `edge`.
- Accent goes on the primary action, the red line, and one accented word per caption. Nowhere else.
- Red never means "error" or "overdue". It means "linked", or "this is the main thing to press".
- OKLCH only. Never pure `#000` or `#fff`. Neutrals stay between hue 235 and 245.
- Light theme only.

## Type

- **Text and headings:** Hanken Grotesk, 400 and 600. Fallback Segoe UI, sans-serif.
- **Utility:** Spline Sans Mono, 400. Fallback Consolas, monospace.

| Step | Size | Line height | Tracking |
|---|---|---|---|
| Thesis | `clamp(2.5rem, min(6.2vw, 10svh), 5.25rem)` | 1.02 | -0.04em |
| Section heading | `clamp(1.875rem, 3.6vw, 3rem)` | 1.08 | -0.032em |
| Row heading | `1.375rem` | 1.25 | -0.018em |
| App screen title | `clamp(1.5rem, 2.2vw, 1.875rem)` | 1.2 | -0.022em |
| App section title | `1.125rem` | 1.35 | -0.01em |
| Body | `1.0625rem` on the page, `1rem` in the app | 1.55 to 1.6 | 0 |
| Utility | `0.8125rem` | 1.5 | 0 |

**Do:** make headings with size, weight 600 and tight tracking. Keep body text under 62 characters a line. Use the utility face for real identifiers: ticket numbers, branch names, initials, short codes.

**Don't:** use weights above 600, set paragraphs in mono, italicise one word of a heading for effect, or add a third face.

## Layout & spacing

- 12 columns on desktop, 4 on mobile. Max width `80rem`. Gutter `clamp(1.25rem, 4vw, 3rem)`.
- Headings sit left with their text beside them, usually 5 to 7 columns each. Not centred.
- **Corners:** 8px on controls, 10px on cards, 14px on panels, 24px on the large pictures of the landing page.
- **Depth:** `paper` on `bg`, with a hairline. Cards get a barely visible shadow. Only things that float (the task panel, messages, the hero window) get a real one.
- Breakpoints at 900px and 600px. No horizontal scrolling at 320px.

## Signature element

**The reflector line.** One continuous red line that leaves a ticket, travels across the page and arrives at its pull request. It is the thesis drawn literally.

- In the hero it connects ticket DC-142 to its pull request. When it lands, the ticket moves from In review to Done.
- It drops from the ticket, turns once at a right angle with a small radius, and enters the pull request from the side.
- It reappears once, as the line joining the three steps, and very small in the logo. Never as decoration.
- On mobile it runs vertically.

## Motion

**Structural** (style chosen in Step 2: **Smooth & premium**)
- Soft hero parallax and Lenis inertia scrolling, desktop only.
- The reflector line draws once and the ticket moves. This is the hero's moment and it is visible before the first scroll.
- Sections reveal with one shared, quiet move.
- Easing `cubic-bezier(0.22, 1, 0.36, 1)`. 200ms for interface, 700 to 1100ms for the hero.

**Polish** (built in Step 5)
- Magnetic primary action in the hero and closing section, desktop only.
- GSAP reveals, one shared move. The process line draws with the scroll and its stops light as the line arrives.
- Hero content rises in once on load. The nav is a plain solid bar that stays at the top.
- Hover: team rows step 6px right, links get a thicker underline, buttons darken.
- **Removed: film grain.** It made the clean surfaces look dirty.
- **Removed: the custom cursor.** Its red dot matched the ends of the reflector line and competed with it. Red means "linked", so the pointer does not get to be red.
- GSAP 3.15.1 and Lenis 1.3.32 load from jsDelivr, pinned with integrity hashes. If they fail, the page is complete without them.

**Restraint rule:** the motion budget goes to the reflector line. If anything else gets noticed first, cut it. Step 5 ended by removing the cursor.

Under `prefers-reduced-motion` the line is already drawn, the ticket is already in Done, and nothing moves. Content is never hidden waiting for a script.

## Components

- **Primary button:** `accent` fill, `paper` text, weight 600. 48px tall on the page, 40px in the app. Label: "Start a workspace".
- **Second button:** `paper` with an `edge` outline.
- **Text link:** `ink` or `quiet`, underlined, 0.2em offset. Hover thickens the underline.
- **Ticket:** `paper`, hairline, utility ID, title in 600, assignee initials in an `ink` tile. No coloured side stripe.
- **Pull request:** branch name in utility, state in a small `ink` chip, always in words.
- **Hero window:** the real app drawn in code, with sidebar and four columns. Under 900px only In review and Done show.
- **Step previews:** each step shows a piece of the real app: task facts, linked code, history. They never show anything the app cannot do.
- **Icons:** 16px outlines, 1.5px stroke, drawn in `app/lib.js`. Always beside words, or on a button with a spoken label.
- **Eyebrow:** 600, `quiet`, one per section, 1 to 3 words. "Early access" sits in a pill.
- **Focus:** 2px `ink` outline on everything interactive.

## Copy rules

- Voice: plain, developer-focused, dry, a little understated.
- Sentence case everywhere except the mono utility. No em dashes.
- Headlines short. Captions 3 to 5 words with one accented word.
- Every claim is specific and checkable. No feature lists, no restated headings.
- Banned words: seamless, supercharge, all-in-one, effortless, ship faster, 10x, luxury, premium, experience, journey, synergy.
- **Launch honesty:** the page describes only what the app does today. GitHub linking and live board updates both work. Notifications, search and custom columns do not exist yet, so the page never mentions them.
- **Status, confirmed by the founder on Dec 27, 2026:** GitHub linking is live and optional, and the page says so. The site keeps the "Early access" label. The example branch in the hero carries its ticket number, because that is how linking works.
- **Proof honesty:** no invented customer numbers, logos or reviews. Reviews come from real people who agreed to be quoted. There are none yet, so the block was removed for launch. Add it back only with real quotes.

## Assets plan

One look for all of it: late-afternoon rain light from a window on the left, grey-blue and slate, one small red object per frame, natural grain, 35mm to 50mm lens feel. Generated in Step 4 from prompts and saved to `assets/`.

**Shared style line, appended to every image prompt:** Late afternoon rain light from a large window on the left, soft and directional, no direct sun. Muted palette of pale grey-blue, slate and dark blue-grey, with one small deep red object as the only saturated colour. Natural film grain, gentle contrast, true-to-life texture, documentary photograph on 35mm film, 40mm lens feel.

| Slot | File | Look | Source |
|---|---|---|---|
| Hero | Built in HTML and SVG | Board, ticket, reflector line, pull request | Code |
| The room | `assets/room.jpg` | Long table by a rainy window, board on a monitor, people seen from behind or side-on | Generated |
| The handoff | `assets/handoff.jpg` | Reaching for a coat at the end of the day, red bike light in frame | Generated |
| Beside the account forms | `assets/workflow.jpg` | Close view of the green cutting mat, a notebook and keyboard | Generated |
| Favicon | `assets/favicon.svg` | Two tickets joined by the red line on `ink`. Also the logo mark | Drawn |

Aspect ratios: room 3:2, workflow 3:4, handoff 4:5. The room is shown at 21:9 on wide screens. On screens under 900px the room is 3:2 and the handoff 4:3, and the workflow picture is hidden, so keep the subject central.

Page spine: hero, problem and origin story, how it works, proof by team type, start, footer.

## Conversion essentials

- "Start a workspace" in the nav, the hero and the closing section, always with the same words.
- One line under the hero button that lowers friction. It must be true, so confirm pricing and sign-up terms first.
- One secondary link at most: "See how linking works".
- Footer with contact and repo links, written the same way everywhere. Details still needed from the founder.
- "Start a workspace" opens `/signup`. "Log in" sits quietly beside it, and is hidden on phones, where the sign-up page links to it.

## The app

Same palette, type and copy rules as the landing page, with less drama: no scroll motion, and one photograph only, beside the forms people see before they are in.

- **Frame:** on screens over 900px the app is a `bg` frame with a 15.5rem sidebar and one rounded `paper` panel for the work. On smaller screens the sidebar becomes a bar on top.
- **Sidebar:** the workspace in an outlined tile, its projects with their short codes, People, Settings, and the account at the bottom. The current place is filled with `wash`.
- **Outside a workspace:** log in, sign up, reset and invites put the form on the left and the picture on the right. Your workspaces and your account are one `paper` panel, centred on `bg`.
- **Red** marks the one main action on a screen. It is never used for errors, overdue dates or deleting. Those are said in words, in ink, at weight 600.
- **Buttons:** one filled red button per screen. Everything else is outlined or an underlined text button. Deleting asks for a second click, or for the name to be typed when it takes more than one task with it.
- **Lists** are one outlined panel with rows inside, never a grid of matching cards. History is a timeline.
- **Board:** columns are `bg` panels that fill the height of the screen. Each has its name, a count, an ink ring that fills up from To do to Done, and a plus. An empty column says what it is for. Above them: the counts, a thin progress bar and the team.
- **Cards** show their facts as small outlined chips with an icon and words. High priority is a soft chip, urgent and overdue are the strong ones.
- **Linked code** is said in words on cards ("Pull request 12 merged") and listed under Code in the task. Pull requests come first, then branches, then commits.
- **Initials** sit in rounded ink tiles. On phones the columns scroll sideways and the next one always shows its edge.
- **Task panel:** floats in from the right over 320ms, and does not move with reduced motion. Its facts are rows of label and value. Status is a menu too, so nobody has to drag.
- **Account screens** (log in, reset, your account) are one narrow column. Changing a password or deleting an account uses an outlined button, and asks for the current password.
- **Messages** appear at the bottom in ink for five seconds and are read out by screen readers.

## Anti-patterns

- The three AI defaults: cream with serif and terracotta, near-black with one acid accent, broadsheet hairlines.
- Linear's dark glow and purple gradients, Jira's corporate blue, Notion's white page with line doodles.
- Gradient text, glassmorphism, identical card grids, big-number hero metric, emoji bullets, Inter as body.
- Fake terminal windows, floating 3D shapes, stock photos of people pointing at screens.
- A second accent. If something needs emphasis, use size or space.
- Drifting into generic tech blue: neutrals stay below 0.03 chroma.

## References

- Mobbin, looked at on Dec 27, 2026, for structure only. Nothing was copied. Plane: a light frame around a white working panel, outlined cards, small icon chips. OpenAI Platform and Vercel: a quiet sidebar where only the current place stands out. Mobbin and Shopify's landing pages: a bold sans headline, then the product itself, large, on a tinted stand.
- The scene above still sets the mood of the photographs.
- Bicycle reflectors and right-angled transit route lines, for the red line.
- DevCollab project brief, Dec 26, 2026.
