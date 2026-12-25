import { EventEmitter } from 'node:events';
import type { Map } from 'maplibre-gl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocateState, mapManager } from './map.manager.svelte';

vi.mock('$lib/utils/layout', () => ({ sideSheetLayout: { current: false } }));
vi.mock('maplibre-gl', () => ({ default: {} }));

let map: EventEmitter;

beforeEach(() => {
  map = Object.assign(new EventEmitter(), { getStyle: () => undefined });
  mapManager.registerMap(map as unknown as Map);
});

describe('locate state', () => {
  it('stays centered while the camera flies to the rider', () => {
    mapManager.locate = LocateState.CENTERED;
    map.emit('move', {});

    expect(mapManager.locate).toBe(LocateState.CENTERED);
  });

  it('is no longer centered after the rider moves the map', () => {
    mapManager.locate = LocateState.CENTERED;
    map.emit('move', { originalEvent: {} });

    expect(mapManager.locate).toBe(LocateState.IDLE);
  });

  it('keeps locating when the rider moves the map before the position arrives', () => {
    mapManager.locate = LocateState.LOCATING;
    map.emit('move', { originalEvent: {} });

    expect(mapManager.locate).toBe(LocateState.LOCATING);
  });
});
