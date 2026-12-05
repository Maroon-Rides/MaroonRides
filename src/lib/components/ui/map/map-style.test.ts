import type { StyleSpecification, VectorSourceSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { BASEMAP_SOURCE, BASEMAP_URL, resolveMapStyle } from './map-style';
import darkStyle from './styles/dark.json';
import lightStyle from './styles/light.json';

const BASE_URL = 'https://web.maroonrides.app/route/1';

const STYLE: StyleSpecification = {
  version: 8,
  sprite: '/map/sprites/light',
  glyphs: '/map/fonts/{fontstack}/{range}.pbf',
  sources: {
    routes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  },
  layers: [],
};

describe('resolveMapStyle', () => {
  it('makes the sprite url absolute against the page origin', () => {
    const style = resolveMapStyle(BASE_URL)(undefined, STYLE);

    expect(style.sprite).toBe('https://web.maroonrides.app/map/sprites/light');
  });

  it('leaves sources untouched', () => {
    const style = resolveMapStyle(BASE_URL)(undefined, STYLE);

    expect(style.sources).toBe(STYLE.sources);
  });
});

describe.each([
  ['light', lightStyle],
  ['dark', darkStyle],
])('%s style', (_name, style) => {
  it('reads the basemap from the bundled archive', () => {
    const basemap = style.sources[BASEMAP_SOURCE] as VectorSourceSpecification;

    expect(basemap.url).toBe(`pmtiles://${BASEMAP_URL}`);
  });
});
