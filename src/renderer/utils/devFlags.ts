/**
 * Dev-only UI controls (Idle/Applying/Active state switcher and Phase 0 badges).
 * Evaluates to `false` in production builds (`electron-vite build`).
 */
export const IS_DEV_UI: boolean = import.meta.env.DEV;
