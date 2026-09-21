/**
 * Hex literals mirroring `DEFAULT_DESIGN_CONFIG.colors`
 * (src/reusable/providers/DesignSystemProvider.tsx), duplicated here for runtime-built
 * HTML fragments (order items/summary/address in order-notification.service.ts) that
 * render at send time — after the `{{color.x}}` build-time substitution pipeline
 * (scripts/generate-email-templates.ts) has already run and is no longer available.
 * `DEFAULT_DESIGN_CONFIG` itself isn't imported here on purpose: its module is
 * `"use client"`-marked (a React provider), which has no place in a server-only
 * runtime service. Must be kept in sync by hand — same sync-by-comment precedent as
 * `ROUGHCARD_GEOMETRY`'s padding in scripts/generate-email-assets.ts.
 */
export const EMAIL_COLORS = {
  onSurface: '#F0DFD8',
  outline: '#8A919C',
  starlight: '#A4CEEB',
  pureWhite: '#FFFFFF',
} as const;
