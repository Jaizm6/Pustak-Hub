# Design System Reference: Material 3 & Material 3 Expressive

> **Trigger Rule:** Whenever the user requests **"Material 3 design"**, **"Material 3 expressive shapes"**, **"Material 3 expressive design"**, or **both**, follow the tokens, shapes, motion physics, and UI patterns documented below.

---

## Primary Sources

1. **Official Material 3 & Material 3 Expressive Spec:** https://m3.material.io/
2. **Reference App (Peta / Petal Browser):** https://github.com/shreyagarwal72/petal
   - Known for real-world Material 3 Expressive UI execution: rounded-polygon expressive shapes (`35`-shape catalog), shape morphing on press/state change, dynamic tonal palettes, spring-physics animations, and ergonomic bottom-anchored floating pill toolbars & segmented lists.

---

## 1. Material 3 Expressive Corner Scale & Surface Tokens

| Token | Value | Usage |
| :--- | :--- | :--- |
| `shape-none` | `0px` | Full-bleed regions |
| `shape-extra-small` | `4px` | Tiny tags, dense inputs |
| `shape-small` | `8px` | Compact chips, list thumbnails |
| `shape-medium` | `12px–16px` | Cards, menus, inner segmented items |
| `shape-large` | `20px` (`20dp`) | Prominent cards, drawers, sheets |
| `shape-extra-large` | `32px` (`32dp`) | Hero containers, expressive modals, large FABs |
| `shape-extra-extra-large` | `48px` (`48dp`) | Showcase cards, large media banners |
| `shape-full` | `9999px` (`full`) | Pills, floating toolbars, connected button groups, badges |

### Asymmetrical & Connected Corner Pairing (Expressive Lists & Button Groups)
- **Segmented Lists (M3 Expressive):** Group related items where outer corners of the first/last items use `20px–24px` (`rounded-t-2xl` / `rounded-b-2xl`), while inner adjacent corners use tight `4px–6px` radii with `2px–3px` gaps on a deeper surface layer (`surface` vs `surface-container`).
- **Connected Button Groups / Split Buttons:** Outer ends use `full` (`9999px`) or `20px`, inner seams use `4px–8px` and smoothly morph toward `12px–full` on active/pressed states.

---

## 2. Expressive Shapes Catalog (35-Shape System & Web SVG Equivalents)

Beyond standard rectangles and pills, M3 Expressive introduces geometric & organic shapes (`RoundedPolygon` equivalents on web via inline `<svg>` `<clipPath>` or `<path>` containers) for avatars, status badges, book/media thumbnails, icon containers, FABs, and loading indicators:

- **Core Geometric:** `Circle`, `Square` (squircle), `Slanted` (skewed card), `Arch` (dome top), `Semicircle`, `Oval`, `Pill`, `Triangle`, `Diamond`, `ClamShell`
- **Multi-Sided Polygons:** `Pentagon`, `Gem` (chamfered diamond), `4-Sided Cookie`, `6-Sided Cookie`, `7-Sided Cookie`, `9-Sided Cookie`, `12-Sided Cookie`
- **Scallops & Stars:** `Sunny` (sunburst), `VerySunny`, `4-Leaf Clover`, `8-Leaf Clover`, `Burst`, `SoftBurst`, `Flower`
- **Organic / Abstract:** `Puffy`, `PuffyDiamond`, `PixelCircle`, `PixelTriangle`, `Bun`, `Heart`, `Arrow`, `Fan`, `Ghostish`, `Boom`, `SoftBoom`

### Web / React Pattern for Expressive Shapes & Shape Morphing
- Wrap icon badges, quick-action FABs, category avatars, and empty-state emblems in SVG-backed expressive shape containers (e.g., `Sunny`, `4-Leaf Clover`, `8-Leaf Cookie`, `Squircle`, `Arch`, `Diamond`).
- **Interactive Shape Morphing:** Morph container corner radius and scale on hover/press/active states:
  - Example: Unselected `rounded-[14px]` -> Selected/Active `rounded-[28px]` or morphing between `Squircle` and `Circle` / `Pill`.
  - Split button trailing chevron rotates `180deg` and morphs from soft-rounded rectangle to full circle when menu opens.

---

## 3. Motion Physics (Spring-Driven Curves)

Replace linear/rigid transitions with expressive spring physics approximations in CSS / Motion (`motion/react` or CSS `cubic-bezier`):

- **Spatial Springs (movement, sizing, shape morphing — natural subtle overshoot):**
  - Expressive Fast Spatial: `cubic-bezier(0.38, 1.21, 0.22, 1.0)` (~`300ms–350ms`)
  - Expressive Default Spatial: `cubic-bezier(0.34, 1.18, 0.25, 1.0)` (~`450ms–500ms`)
  - Expressive Slow Spatial: `cubic-bezier(0.32, 1.12, 0.28, 1.0)` (~`600ms`)
- **Effects Springs (color, opacity — zero overshoot):**
  - Effects Default: `cubic-bezier(0.2, 0, 0, 1)` (~`200ms–300ms`)
- **Tactile Press Feedback:** `active:scale-[0.96]` paired with dynamic corner-radius tightening/morphing.

---

## 4. Component & Layout Patterns (M3 Expressive + Petal Browser)

1. **Floating Toolbars & Bottom-Anchored Navigation:**
   - Capsule-shaped (`rounded-full`) floating bottom/top toolbars with tonal elevation (`surface-container-high`), soft border contrast, and spring-animated active pill indicators.
2. **Expressive Segmented Lists & Cards (Settings, Menus, Book Rows):**
   - Each card/row lives inside a distinct tonal container with `2px`–`4px` spacing between grouped items, `20px` outer corners, `4px–8px` inner corners, and expressive shaped leading icon badges (`4-Leaf Clover`, `Cookie`, `Squircle`).
3. **Split Buttons & FAB Menus:**
   - Primary action paired with a secondary chevron button separated by a subtle seam; clicking expands an expressive staggered-spring menu or morphs the container.
4. **Expressive Progress & Loading Indicators:**
   - Short waits (`<5s`): morphing multi-shape loading indicator inside a tonal badge.
   - Progress bars: wavy or thick rounded-cap tracks with clear stop dots and high-contrast fill.
5. **Tonal Surface Hierarchy & Editorial Typography Pairing:**
   - Clear separation across `background` -> `surface-container-low` -> `surface-container` -> `surface-container-high` -> `surface-container-highest`.
   - High-contrast `on-primary` / `on-primary-container` pairing with expressive display serif/sans headlines and clean numeric metrics.

---

## 5. Additional Animation/UI Libraries & Reference Apps

### Animation & UI Libraries
- mojs
- theatre.js
- Rive
- PixiJS
- Popmotion
- react-three-fiber
- drei
- LottieFiles
- ScrollMagic
- Locomotive Scroll
- Motion Canvas
- vfx-js

### Reference Apps
- Fourpage
- Shelf
- Read Era Premium

