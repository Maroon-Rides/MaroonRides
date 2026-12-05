import type { TransformStyleFunction } from 'maplibre-gl';

/** Must match the basemap source url in the bundled styles, which the pmtiles protocol uses to find the archive. */
export const BASEMAP_URL = '/map/cstat.pmtiles';

export const BASEMAP_SOURCE = 'protomaps';

export function resolveMapStyle(baseUrl: string): TransformStyleFunction {
  return (_previous, next) => ({
    ...next,
    // MapLibre rejects relative sprite URLs.
    sprite: typeof next.sprite === 'string' ? new URL(next.sprite, baseUrl).href : next.sprite,
  });
}
