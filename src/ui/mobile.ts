// src/ui/mobile.ts
// Shared helpers for touch-friendly UI and safe HTML rendering.

export function getResponsiveWheelSize(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return 560;
  }

  if (viewportWidth < 480) {
    return Math.max(280, Math.floor(viewportWidth - 32));
  }

  if (viewportWidth < 900) {
    return 420;
  }

  return 560;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
