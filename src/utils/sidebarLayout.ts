export const SIDEBAR_COLLAPSED_WIDTH = 72;
export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_DEFAULT_WIDTH = 240;
export const SIDEBAR_MAX_WIDTH = 380;
export const SIDEBAR_COLLAPSE_THRESHOLD = 128;

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.round(
    Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width))
  );
}

export function resolveSidebarDragState(
  pointerClientX: number,
  previousExpandedWidth: number
): {
  collapsed: boolean;
  expandedWidth: number;
  effectiveWidth: number;
} {
  if (!Number.isFinite(pointerClientX)) {
    const safeWidth = clampSidebarWidth(previousExpandedWidth);
    return {
      collapsed: false,
      expandedWidth: safeWidth,
      effectiveWidth: safeWidth,
    };
  }

  if (pointerClientX <= SIDEBAR_COLLAPSE_THRESHOLD) {
    const preserved = clampSidebarWidth(previousExpandedWidth);
    return {
      collapsed: true,
      expandedWidth: preserved,
      effectiveWidth: SIDEBAR_COLLAPSED_WIDTH,
    };
  }

  const nextWidth = clampSidebarWidth(pointerClientX);
  return {
    collapsed: false,
    expandedWidth: nextWidth,
    effectiveWidth: nextWidth,
  };
}
