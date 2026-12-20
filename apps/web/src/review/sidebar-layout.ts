/**
 * Pure resolver for the review sidebar layout.
 *
 * Below 768px the sidebar is a bottom sheet; between 768px and 1407px it
 * pushes the content and the scroll container reserves 20rem of right
 * padding; at 1408px and above it overlays the right gutter as before.
 */
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';

/**
 * Media query matching viewports wide enough to overlay the sidebar.
 *
 * The reading column is 80% wide, capped at 48rem and centred, so its right
 * gutter is `(viewport - min(0.8 * viewport, 48rem)) / 2`. For the gutter to
 * fit the 20rem sidebar we need `(viewport - 48rem) / 2 >= 20rem` once the
 * column hits its 48rem cap, giving viewport >= 88rem (1408px at a 16px root).
 */
export const SIDEBAR_OVERLAY_QUERY = '(min-width: 1408px)';

/** Layout mode for the review sidebar. */
export type SidebarLayout = 'sheet' | 'push' | 'overlay';

/**
 * Choose the review sidebar layout for the current viewport.
 *
 * @param narrow - Whether the viewport is below the 768px narrow boundary.
 * @param wide - Whether the viewport matches {@link SIDEBAR_OVERLAY_QUERY}.
 * @returns 'sheet' when narrow, 'overlay' when wide and not narrow, else 'push'.
 */
export function resolveSidebarLayout(narrow: boolean, wide: boolean): SidebarLayout {
  if (narrow) return 'sheet';
  if (wide) return 'overlay';
  return 'push';
}

/**
 * Track the review sidebar layout for the current viewport.
 *
 * @returns The resolved layout mode, re-rendering when either media query changes.
 */
export function useSidebarLayout(): SidebarLayout {
  const narrow = useMediaQuery(NARROW_QUERY);
  const wide = useMediaQuery(SIDEBAR_OVERLAY_QUERY);
  return resolveSidebarLayout(narrow, wide);
}
