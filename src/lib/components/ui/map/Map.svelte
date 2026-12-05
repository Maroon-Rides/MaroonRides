<script module lang="ts">
  import MapLibreGL from 'maplibre-gl';
  import { PMTiles, Protocol, ResolvedValueCache } from 'pmtiles';
  import { BufferSource } from './buffer-source';
  import { BASEMAP_SOURCE, BASEMAP_URL } from './map-style';

  // Module scope starts the download when the app loads instead of when the map mounts.
  // ResolvedValueCache drops a failed header read, so a later read can retry the download.
  const basemap = new PMTiles(new BufferSource(BASEMAP_URL), new ResolvedValueCache());
  const protocol = new Protocol({ errorOnMissingTile: true });
  protocol.add(basemap);
  MapLibreGL.addProtocol('pmtiles', protocol.tile);
</script>

<script lang="ts">
  import { themeManager, type Theme } from '$lib/managers/theme.manager.svelte';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import { onDestroy, onMount, setContext } from 'svelte';
  import Spinner from '../spinner/spinner.svelte';
  import { resolveMapStyle } from './map-style';
  import darkStyle from './styles/dark.json';
  import lightStyle from './styles/light.json';

  type MapStyleOption = string | MapLibreGL.StyleSpecification;

  // Thrown by the pmtiles protocol for tiles outside the extract. MapLibre draws a lower zoom instead.
  const MISSING_TILE_ERROR = 'Tile not found.';

  interface Props {
    children?: import('svelte').Snippet;
    styles?: {
      light?: MapStyleOption;
      dark?: MapStyleOption;
    };
    theme?: Theme;
    /** Map projection type. Use `{ type: "globe" }` for 3D globe view. */
    projection?: MapLibreGL.ProjectionSpecification;
    center?: [number, number];
    zoom?: number;
    options?: Omit<MapLibreGL.MapOptions, 'container' | 'style'>;
    onload?: (map: MapLibreGL.Map) => void;
  }

  const defaultStyles = {
    dark: darkStyle as MapLibreGL.StyleSpecification,
    light: lightStyle as MapLibreGL.StyleSpecification,
  };

  const INITIAL_CENTER: [number, number] = [-96.3696, 30.5953];
  const INITIAL_ZOOM = 13;
  // Lets the map zoom in past the deepest tiles in the archive.
  const OVERZOOM_LEVELS = 2;
  // After these run out, the basemap only retries when the device comes back online.
  const BASEMAP_RETRY_DELAYS_MS = [1_000, 5_000, 15_000, 60_000];

  let {
    children,
    styles,
    theme: _theme = 'light',
    projection,
    options = {},
    onload,
  }: Props = $props();

  let mapContainer: HTMLDivElement;
  let map: MapLibreGL.Map | null = $state(null);
  let bounds: MapLibreGL.LngLatBounds | null = $state(null);
  let isMounted = $state(false);
  let isLoaded = $state(false);
  let loadedStyle: MapStyleOption | null = $state(null);
  let requestedStyle: MapStyleOption | null = null;

  const mapStyles = $derived({
    dark: styles?.dark ?? defaultStyles.dark,
    light: styles?.light ?? defaultStyles.light,
  });

  const currentStyle = $derived(themeManager.theme === 'light' ? mapStyles.light : mapStyles.dark);

  const isReady = $derived(isMounted && isLoaded);

  const transformStyle = resolveMapStyle(window.location.href);

  export type MapContext = {
    getMap: () => MapLibreGL.Map | null;
    getBounds: () => MapLibreGL.LngLatBounds | null;
    isLoaded: () => boolean;
    /**
     * The style currently live on the map, or null while one is loading. Loading a style
     * discards every source and layer, so anything that adds them belongs in an effect
     * that reads this.
     */
    getStyle: () => MapStyleOption | null;
  };

  setContext<MapContext>('map', {
    getMap: () => map,
    getBounds: () => bounds,
    isLoaded: () => isReady,
    getStyle: () => loadedStyle,
  });

  onMount(() => {
    isMounted = true;

    requestedStyle = currentStyle;

    const mapInstance = new MapLibreGL.Map({
      container: mapContainer,
      renderWorldCopies: false,
      // TODO move attribution elsewhere
      attributionControl: false,
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      fadeDuration: 0,
      // Rendering at full device resolution is too slow.
      pixelRatio: Math.min(window.devicePixelRatio, 1.5),
      ...options,
    });

    mapInstance.on('error', ({ error }) => {
      if (error.message !== MISSING_TILE_ERROR) {
        console.error(error);
      }
    });

    mapInstance.on('style.load', () => {
      if (projection) {
        mapInstance.setProjection(projection);
      }
      loadedStyle = requestedStyle;
    });

    // 'load' waits for every visible tile, so overlays would appear after the whole basemap.
    mapInstance.once('style.load', () => {
      isLoaded = true;
      onload?.(mapInstance);
    });

    mapInstance.setStyle(requestedStyle, { transformStyle });
    map = mapInstance;

    applyBasemapLimits(mapInstance);
  });

  function applyBasemapLimits(mapInstance: MapLibreGL.Map, retryDelays = BASEMAP_RETRY_DELAYS_MS) {
    basemap
      .getHeader()
      .then((h) => {
        if (map !== mapInstance) return;

        bounds = new MapLibreGL.LngLatBounds([h.minLon, h.minLat], [h.maxLon, h.maxLat]);
        mapInstance.setMaxBounds(bounds);
        mapInstance.setMaxZoom(h.maxZoom + OVERZOOM_LEVELS);
      })
      .catch(() => {
        const [delay, ...laterDelays] = retryDelays;
        const pending = new AbortController();

        const retry = () => {
          if (pending.signal.aborted) return;
          pending.abort();
          retryBasemap(mapInstance, laterDelays);
        };

        window.addEventListener('online', retry, { signal: pending.signal });
        if (delay !== undefined) setTimeout(retry, delay);
      });
  }

  function retryBasemap(mapInstance: MapLibreGL.Map, retryDelays: number[]) {
    if (map !== mapInstance) return;

    // Setting the same url makes MapLibre request the basemap and its tiles again.
    const source = mapInstance.getSource<MapLibreGL.VectorTileSource>(BASEMAP_SOURCE);
    if (source?.url) source.setUrl(source.url);

    applyBasemapLimits(mapInstance, retryDelays);
  }

  $effect(() => {
    const style = currentStyle;

    if (!map || !isLoaded || style === requestedStyle) {
      return;
    }

    requestedStyle = style;
    loadedStyle = null;
    map.setStyle(style, { diff: false, transformStyle });
  });

  onDestroy(() => {
    map?.remove();
    map = null;
    bounds = null;
    isLoaded = false;
    loadedStyle = null;
  });
</script>

<div bind:this={mapContainer} class="relative h-full w-full">
  {#if !isReady}
    <div class="absolute inset-0 flex items-center justify-center">
      <Spinner class="size-8" />
    </div>
  {:else}
    {@render children?.()}
  {/if}
</div>
