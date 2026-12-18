# StudyRAG Design System (`DESIGN.md`)

Visual World: **Nocturnal Conservatory Library** — a quiet, evidence-first reading room framed by dark botanical glasshouse architecture at twilight. Deep forest-slate grounds keep long study sessions calm and legible; a single mineral-amber accent guides every primary action and accepted citation.

---

## 1. Colour System (6 Core Roles, 1 Locked Accent)

Never use pure black (`#000000`), flat gray (`#888888`), AI-purple gradients, or zero-offset neon halos. Secondary text is always tinted toward the forest-slate ground.

| Role | Token | Value | Usage & Contrast Rule |
|---|---|---|---|
| **Canvas** | `--sr-canvas` | `#0B1412` | Deep forest-slate page ground and backdrop tone. |
| **Surface** | `--sr-surface` | `#121E1B` | Elevated panels, glass bases (`rgba(18, 30, 27, 0.80)` with `backdrop-filter: blur(18px)`). |
| **Surface Quiet** | `--sr-surface-2` | `#182723` | Interactive inputs, hover rows, active tabs (never nested cards). |
| **Ink** | `--sr-ink` | `#F1EDE4` | Primary bone text (contrast on `#0B1412`: **15.8:1**; on `#121E1B`: **13.6:1**). |
| **Ink Soft** | `--sr-ink-soft` | `#A4B5AE` | Tinted sage-mist secondary prose & metadata (contrast on `#121E1B`: **7.5:1**, ≥ 4.5:1). |
| **Ink Muted** | `--sr-ink-muted` | `#7E938B` | Captions, placeholders, inactive labels (contrast on `#121E1B`: **4.9:1**, ≥ 4.5:1). |
| **Accent** | `--sr-accent` | `#E3A34C` | Single locked brand accent: primary CTA fill, active tab indicator, citation chips, focus rings. |
| **Accent Ink** | `--sr-accent-ink` | `#0B1412` | High-contrast ink on `--sr-accent` buttons (**9.1:1**). |
| **Hairline** | `--sr-line` | `rgba(241, 237, 228, 0.13)` | Subtle 1px structural dividers & edge light (`--sr-edge`: `rgba(241, 237, 228, 0.18)` top lip). |

### Semantic Evidence Tokens (Study Room & Retrieval Lab Only)
- **Accepted / Grounded:** `--sr-pass: #63C492` (tint bg `rgba(99, 196, 146, 0.12)`)
- **Rejected / Abstention:** `--sr-reject: #E07560` (tint bg `rgba(224, 117, 96, 0.12)`)

---

## 2. Typography (2 Families Maximum)

1. **Display (`--sr-font-display`):** `Newsreader` (loaded from Google Fonts / self-hosted fallback) — editorial serif voice for the cover thesis, section headings, and room titles.
   - Display size max: `clamp(2.6rem, 5.2vw, 4.75rem)` on desktop; stepped down to `clamp(2.1rem, 8.5vw, 2.75rem)` below `700px`.
   - Line-height `0.98`–`1.06`, tracking `-0.025em` (never tighter than `-0.04em`), `text-wrap: balance`.
2. **Body & Data (`--sr-font-sans`):** `IBM Plex Sans` — crisp neo-grotesk for UI controls, prose, citations, and benchmark figures.
   - Body copy: `1rem` (`16px`), line-height `1.62` (compensated for light-on-dark readability), max measure `64ch`, `text-wrap: pretty`.
   - Numeric readouts (nDCG@10, MRR, latency, page numbers, chunk counts): `font-variant-numeric: tabular-nums` within `IBM Plex Sans` (no third monospace font family).

---

## 3. Spacing, Radii, Elevation & Browser Surfaces

- **Scale (4px base):** `4, 8, 12, 16, 24, 32, 48, 64, 96px`. Always place more space above a heading than below it.
- **Radii (one consistent family):** Containers `14px`, inputs & inner controls `10px`, primary pill actions & status badges `999px`.
- **Elevation (declare once, never border + wide shadow together):**
  - Translucent glass rooms/panels: `1px solid var(--sr-line)` + `1px` top highlight lip (`inset 0 1px 0 var(--sr-edge)`), zero heavy drop shadow.
  - Floating top navigation & primary pill CTA: offset tinted shadow (`0 12px 30px rgba(4, 10, 8, 0.45)`) without heavy outer border.
- **Browser surfaces:** Styled `::selection` (amber wash), `caret-color: var(--sr-accent)`, `2px solid var(--sr-accent)` `:focus-visible` with `3px` offset, thin dark-tinted scrollbars, and `text-underline-offset: 0.22em`.

---

## 4. Motion Choreography

- **Scroll Stage (`<WorldStage>`):** Single `requestAnimationFrame` scroll + subtle pointer loop writing `--sc-p` (`0..1`) and `--sc-px`/`--sc-py` directly to the stage DOM node (zero React re-renders per frame).
- **UI Transitions:** Exponential ease-out `--sr-ease: cubic-bezier(0.23, 1, 0.32, 1)`, durations `140–240ms`, animating only `transform` and `opacity`. Active press feedback `scale(0.98)`.
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` freezes plane translation into a clean static framing and removes position transitions while retaining opacity clarity.

---

## 5. Hard Bans (Zero Exceptions)

1. **No em dashes (`—`) anywhere in visible UI copy.** Use periods, commas, colons, or parentheses.
2. **No eyebrow / kicker labels above headings.**
3. **No section numbering (`01 / 03`, `02`).**
4. **No scroll cues** (`Scroll to explore`, animated mouse icons).
5. **No 3-identical-column icon+heading+text feature grids.** Use asymmetric two-column splits or editorial rows.
6. **No nested cards.** Never put solid or bordered cards inside translucent glass panels; separate content with spacing and hairline dividers.
7. **No colored `border-left` stripes** (`>1px`) on callouts, traces, or list items.
8. **No emoji icons.** Use crisp `lucide-react` SVG icons at a single stroke weight (`1.6`).
9. **No baked text in generated images.** All headlines and captions are real selectable HTML.
10. **No full-frame muddy overlay over hero art.** Use localized sibling scrims behind text columns only.
