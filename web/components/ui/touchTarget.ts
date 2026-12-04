/**
 * ux-ui.md §5.4 (owner's decision of 2026-12-04, #1084): every control offers a
 * 44 × 44 px hit area on a phone. Either the control is drawn that size there
 * (`PHONE_TARGET`), or the hit area of a small control grows with an invisible
 * `::after` layer: nothing is resized or moved, so no row gets wider or taller.
 * Neighbours need a gap of the sum of their overhangs, or their areas overlap.
 * Checked in a browser on the main pages at 360 px (e2e `layout-fit`).
 */

/** Drawn at least 44 × 44 px on a phone: HeroUI's `sm` (32 px) and `md` (40 px) buttons, tabs, select triggers. */
export const PHONE_TARGET = 'max-sm:min-h-11 max-sm:min-w-11';

/** A 32 px icon button (HeroUI `size="sm"` `isIconOnly`) → 44 px (6 px each side; HeroUI buttons clip their overflow). */
export const PHONE_ICON_BUTTON = 'max-sm:overflow-visible max-sm:after:absolute max-sm:after:-inset-1.5 max-sm:after:content-[""]';

/** A 24 px bare icon button (`p-1` around 16 px): 10 px above and below. Sideways, `HIT_LEFT`/`HIT_RIGHT` pick the room each one has. */
const PHONE_PAD_Y = 'max-sm:relative max-sm:after:absolute max-sm:after:-inset-y-2.5 max-sm:after:content-[""]';
/** Last of a row, with the drawer's 20 px margin to its right (and 4 px to its neighbour on the left). */
export const PHONE_ICON_END = `${PHONE_PAD_Y} max-sm:after:-left-0.5 max-sm:after:-right-5`;
/** First of two neighbours, 4 px apart: 18 px on its left so it reaches 44 px too (#1084). */
export const PHONE_ICON_START = `${PHONE_PAD_Y} max-sm:after:-left-4.5 max-sm:after:-right-0.5`;
/** Alone in its row, with room on both sides. */
export const PHONE_ICON_ALONE = 'max-sm:relative max-sm:after:absolute max-sm:after:-inset-2.5 max-sm:after:content-[""]';
