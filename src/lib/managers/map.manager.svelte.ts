import type { Direction, Location, Route, Stop } from '$lib/data/types';
import { findBoundingBox } from '$lib/utils/geo';
import { SIDE_SHEET_OCCUPIED_PX, sideSheetLayout } from '$lib/utils/layout';
import MapLibreGL, { type VectorSourceSpecification } from 'maplibre-gl';

export enum LocateState {
  IDLE = 'idle',
  LOCATING = 'locating',
  CENTERED = 'centered',
}

export type MapSelection = { type: 'bus'; id: string } | { type: 'stop'; id: string } | null;

class MapManager {
  map: MapLibreGL.Map | null = $state(null);

  /** Whether the camera is on the rider, or on its way to find them. */
  locate: LocateState = $state(LocateState.IDLE);

  /** The direction the rider last chose, on any route. Read it with `directionOn`. */
  selectedDirectionId: string = $state('');

  /** The one map item with an open popup. */
  selected: MapSelection = $state(null);

  attribution: string = $state('');

  mapWidth: number = $state(0);
  mapHeight: number = $state(0);

  #uncenter = () => {
    if (this.locate === LocateState.CENTERED) this.locate = LocateState.IDLE;
  };

  // Centering the map can turn it too, and only moves by the rider have an original event.
  #uncenterOnGesture = ({ originalEvent }: MapLibreGL.MapLibreEvent<unknown>) => {
    if (originalEvent) this.#uncenter();
  };

  // getStyle() returns undefined while a style is loading, so keep listening until it resolves
  #readAttribution = () => {
    const source = this.map?.getStyle()?.sources.protomaps as VectorSourceSpecification | undefined;
    if (!source?.attribution) return;

    this.attribution = source.attribution;
    this.map?.off('styledata', this.#readAttribution);
  };

  registerMap(map: MapLibreGL.Map) {
    this.map = map;

    map.on('rotate', this.#uncenterOnGesture);
    map.on('pitch', this.#uncenterOnGesture);
    map.on('dragstart', this.#uncenter);
    map.on('styledata', this.#readAttribution);

    this.#readAttribution();
  }

  unregisterMap() {
    this.map?.off('rotate', this.#uncenterOnGesture);
    this.map?.off('pitch', this.#uncenterOnGesture);
    this.map?.off('dragstart', this.#uncenter);
    this.map?.off('styledata', this.#readAttribution);

    this.map = null;
  }

  directionOn(route: Route): Direction | undefined {
    return (
      route.directions.find(({ id }) => id === this.selectedDirectionId) ?? route.directions[0]
    );
  }

  zoomToStop(stop: Stop) {
    if (!this.map) return;

    this.#uncenter();
    this.selected = { type: 'stop', id: stop.id };

    this.map.flyTo({
      center: [stop.location.longitude, stop.location.latitude],
      zoom: 17,
      duration: 750,
      offset: sideSheetLayout.current
        ? [SIDE_SHEET_OCCUPIED_PX / 2, 0]
        : [0, -this.mapHeight * 0.225],
    });
  }

  #sheetPadding(): MapLibreGL.PaddingOptions {
    if (sideSheetLayout.current) {
      return {
        top: this.mapHeight * 0.1,
        bottom: this.mapHeight * 0.1,
        left: SIDE_SHEET_OCCUPIED_PX + 40,
        right: 40,
      };
    }

    return {
      top: this.mapHeight * 0.1,
      bottom: this.mapHeight * 0.45 + 8,
      left: 40,
      right: 40,
    };
  }

  zoomToFitPoints(points: Location[]) {
    const [min, max] = findBoundingBox(points);
    if (!min || !max) return;

    this.#uncenter();

    this.map?.fitBounds(
      [
        [min.longitude, min.latitude],
        [max.longitude, max.latitude],
      ],
      {
        padding: this.#sheetPadding(),
        duration: 1000,
        maxZoom: 16,
      },
    );
  }
}

// Persist mapManager across Svelte HMRs
let mapManager: MapManager;

if (import.meta.hot && import.meta.hot.data) {
  if (!import.meta.hot.data.mapManager) {
    import.meta.hot.data.mapManager = new MapManager();
  }
  mapManager = import.meta.hot.data.mapManager;
} else {
  mapManager = new MapManager();
}

export { mapManager };
