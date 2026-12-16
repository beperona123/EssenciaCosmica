/**
 * Espelho manual de `DEFAULT_DESIGN_CONFIG.colors` (src/reusable/providers/DesignSystemProvider.tsx)
 * para fragmentos HTML montados em runtime após o build de templates.
 * Não importa o provider diretamente porque ele é `"use client"`.
 */
export const EMAIL_COLORS = {
  onSurface: '#F0DFD8',
  outline: '#8A919C',
  starlight: '#A4CEEB',
  pureWhite: '#FFFFFF',
} as const;
