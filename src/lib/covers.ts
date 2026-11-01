/**
 * Zynalive's own cover pictures (drawn for the app by scripts, no third-party images). The owner
 * picks one per pinned ID on Home (`pinned_profiles.cover` stores only the name); with none picked
 * Home uses the person's own cover photo, then a cover chosen from their ID so it never changes.
 */
export const COVERS = {
  'aurora-night': require('../../assets/covers/aurora-night.jpg'),
  'aurora-violet': require('../../assets/covers/aurora-violet.jpg'),
  'brand-mesh': require('../../assets/covers/brand-mesh.jpg'),
  galaxy: require('../../assets/covers/galaxy.jpg'),
  'neon-bokeh': require('../../assets/covers/neon-bokeh.jpg'),
  synthwave: require('../../assets/covers/synthwave.jpg'),
  'sunset-peaks': require('../../assets/covers/sunset-peaks.jpg'),
  'moon-ocean': require('../../assets/covers/moon-ocean.jpg'),
  'rainy-night': require('../../assets/covers/rainy-night.jpg'),
  'forest-mist': require('../../assets/covers/forest-mist.jpg'),
  'desert-gold': require('../../assets/covers/desert-gold.jpg'),
  'blossom-sky': require('../../assets/covers/blossom-sky.jpg'),
} as const;

export type CoverName = keyof typeof COVERS;
export const COVER_NAMES = Object.keys(COVERS) as CoverName[];

export function isCoverName(name: string | null | undefined): name is CoverName {
  return !!name && name in COVERS;
}

/** The same cover for the same ID every time. */
export function defaultCover(id: string): CoverName {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return COVER_NAMES[Math.abs(h) % COVER_NAMES.length];
}
