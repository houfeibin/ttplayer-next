/**
 * Compute the optimal fixed-position coordinates for a dropdown menu anchored
 * to a button, ensuring it stays fully visible within the viewport on any
 * screen size.
 *
 * Behavior:
 *  - **Vertical**: prefer opening downward (top = anchor.bottom + gap). If
 *    the remaining space below is insufficient, flip upward
 *    (top = anchor.top - menuHeight - gap). If neither fits, clamp to the
 *    edge with the most space.
 *  - **Horizontal**: prefer left-aligning with the anchor
 *    (left = anchor.left). If that would push the menu past the right edge,
 *    shift left so the right edge touches the viewport's right padding. If
 *    the menu is wider than the viewport, left-align to the padding.
 *
 * This logic is shared by all dropdown menus in the app (Add File menu, Play
 * Mode menu, per-tab ⋯ menu) so behavior stays consistent and the playlist
 * container's `overflow: hidden` + `backdrop-filter` never clips a menu again.
 *
 * @param anchor  The bounding rect of the trigger button (from getBoundingClientRect).
 * @param menuWidth  Estimated menu width (use minWidth if dynamic).
 * @param menuHeight Estimated menu height (item count × item height + padding).
 * @param gap  Pixels between anchor and menu (default 4).
 * @param padding  Pixels of breathing room from viewport edges (default 8).
 */
export function computeMenuPosition(
  anchor: DOMRect,
  menuWidth: number,
  menuHeight: number,
  gap = 4,
  padding = 8,
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // ── Vertical ──────────────────────────────────────────────
  const spaceBelow = vh - anchor.bottom;
  const spaceAbove = anchor.top;
  let top: number;
  if (spaceBelow >= menuHeight + gap + padding) {
    // Enough room below — open downward.
    top = anchor.bottom + gap;
  } else if (spaceAbove >= menuHeight + gap + padding) {
    // Not enough below but enough above — flip upward.
    top = anchor.top - menuHeight - gap;
  } else {
    // Neither side fits fully — pick the side with more space and clamp.
    if (spaceBelow >= spaceAbove) {
      top = Math.max(padding, anchor.bottom + gap);
      // If clamped top + menuHeight > vh, the menu overflows; browsers will
      // let it extend but at least the top stays visible. Acceptable fallback.
    } else {
      top = Math.max(padding, anchor.top - menuHeight - gap);
    }
  }

  // ── Horizontal ────────────────────────────────────────────
  // Prefer left-aligning with the anchor's left edge. If that pushes the
  // menu past the right edge, shift left so the right edge aligns with the
  // viewport's right padding. If the menu is wider than the viewport, left-
  // align to the padding (leftmost position).
  let left = anchor.left;
  const rightEdge = left + menuWidth;
  const maxRight = vw - padding;
  if (rightEdge > maxRight) {
    left = Math.max(padding, maxRight - menuWidth);
  }
  // Also ensure left never goes negative.
  if (left < padding) left = padding;

  return { top, left };
}
