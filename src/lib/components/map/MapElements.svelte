<script lang="ts">
  import { goto, onNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import {
    circleLayerId,
    type MapCircle,
    type MapCircleStyle,
  } from '$lib/components/ui/map/MapCircleLayer.svelte';
  import { useRoutes, useVehicles } from '$lib/data/app';
  import { departureStop } from '$lib/data/stop_estimates';
  import { type Bus, type Direction, type Location, type Route, type Stop } from '$lib/data/types';
  import { frontPageManager } from '$lib/managers/frontpage.manager.svelte';
  import { mapManager } from '$lib/managers/map.manager.svelte';
  import { themeManager } from '$lib/managers/theme.manager.svelte';
  import { getLighterColor } from '$lib/utils/utils';
  import { Geolocation } from '@capacitor/geolocation';
  import { processRoutePlanMapComponents } from '$lib/utils/route-planning';
  import { castArray, maxBy, uniqBy } from 'lodash-es';
  import { onMount, untrack } from 'svelte';
  import MapCircleLayer from '../ui/map/MapCircleLayer.svelte';
  import MapMarker from '../ui/map/MapMarker.svelte';
  import MapRoute from '../ui/map/MapRoute.svelte';
  import MarkerContent from '../ui/map/MarkerContent.svelte';
  import PlanMapElements from './PlanMapElements.svelte';
  import { resolveMapView } from './map-view';
  import BusMarker from './marker/BusMarker.svelte';
  import BusPopup from './popup/BusPopup.svelte';
  import StopPopup from './popup/StopPopup.svelte';

  const STOPS_ID = 'stops';

  const routes = useRoutes();
  // Its own value, so opening a page does not make a new list and move the camera.
  const shownRoutes = $derived(frontPageManager.shownRoutes(routes.data ?? []));
  const view = $derived(resolveMapView(page, routes.data ?? [], shownRoutes));
  const openRoute = $derived(view.kind === 'route' ? view.route : null);
  const drawnRoutes = $derived(view.kind === 'overview' ? view.routes : openRoute);
  const trip = $derived(
    view.kind === 'trip' ? processRoutePlanMapComponents(view.plan, view.step) : null,
  );
  const busLocations = useVehicles(() => ({ route: openRoute }));

  // Only a change of subject moves the camera. Fitting also reads the window size, which must not.
  $effect(() => {
    const points = trip
      ? trip.highlighted.length > 0
        ? trip.highlighted
        : trip.markers
      : castArray(drawnRoutes ?? []).flatMap((route) =>
          route.directions.flatMap((direction) => direction.pathPoints),
        );
    untrack(() => mapManager.zoomToFitPoints(points));
  });

  onNavigate(() => {
    mapManager.selected = null;
  });

  let userLocation: Location | null = $state(null);

  onMount(() => {
    let watchId: string | null = null;

    Geolocation.watchPosition({ enableHighAccuracy: true }, (location) => {
      if (location) userLocation = location.coords;
    })
      .then((id) => (watchId = id))
      .catch((error) => console.error('Error requesting location permissions:', error));

    return () => {
      if (watchId) Geolocation.clearWatch({ id: watchId });
    };
  });

  const drawnRouteIds = $derived(castArray(drawnRoutes ?? []).map((route) => route.id));

  function isDirectionSelected(directionId: string) {
    return view.kind !== 'route' || view.direction?.id === directionId;
  }

  // Stacked routes all fire on one tap. The one drawn on top wins.
  let tappedRoutes: Array<{ route: Route; index: number }> = [];

  function onRouteTap(route: Route, index: number) {
    tappedRoutes.push({ route, index });
    // Runs once every route's onclick for this tap has fired.
    if (tappedRoutes.length === 1) queueMicrotask(openTopmostRoute);
  }

  function openTopmostRoute() {
    const topmost = maxBy(tappedRoutes, 'index')!.route;
    tappedRoutes = [];
    goto(`/route/${topmost.id}`);
  }

  const stopsByDirection = $derived(
    (openRoute?.directions ?? []).map((direction) => ({
      direction,
      stops: uniqBy(direction.stops, 'id'),
    })),
  );

  // Timepoints are square DOM markers, not circles.
  const stopCircles = $derived(
    stopsByDirection.flatMap(({ direction, stops }) =>
      stops
        .filter((stop) => !stop.isTimepoint)
        .map(
          (stop): MapCircle => ({
            id: `${direction.id}-${stop.id}`,
            longitude: stop.location.longitude,
            latitude: stop.location.latitude,
          }),
        ),
    ),
  );

  const timepointStops = $derived(
    stopsByDirection.flatMap(({ direction, stops }) =>
      stops.filter((stop) => stop.isTimepoint).map((stop) => ({ direction, stop })),
    ),
  );

  const stopColors = $derived.by(() => {
    const route = openRoute;
    if (!route) return null;

    const color = themeManager.tintFor(route);
    return { color, strokeColor: getLighterColor(color) };
  });

  const stopCircleStyles = $derived.by(() => {
    if (!stopColors) return {};
    const { color, strokeColor } = stopColors;

    return Object.fromEntries(
      stopsByDirection.flatMap(({ direction, stops }) => {
        const opacity = isDirectionSelected(direction.id) ? 1 : 0.5;
        return stops.map((stop): [string, MapCircleStyle] => [
          `${direction.id}-${stop.id}`,
          { color, strokeColor, opacity },
        ]);
      }),
    );
  });

  function selectStop(stopId: string) {
    mapManager.selected = stopId === selectedStop?.stop.id ? null : { type: 'stop', id: stopId };
  }

  const stopsByCircleId = $derived(
    new Map<string, Stop>(
      stopsByDirection.flatMap(({ direction, stops }) =>
        stops.map((stop) => [`${direction.id}-${stop.id}`, stop] as const),
      ),
    ),
  );

  const selectedBus = $derived(
    mapManager.selected?.type === 'bus'
      ? busLocations.data?.find((bus) => bus.id === mapManager.selected?.id)
      : null,
  );

  const selectedStop = $derived.by(() => {
    const route = openRoute;
    if (!route || mapManager.selected?.type !== 'stop') return null;

    const stopId = mapManager.selected.id;
    for (const { direction, stops } of stopsByDirection) {
      const stop = stops.find((candidate) => candidate.id === stopId);
      if (stop) return { route, stop, estimateStop: departureStop(route, direction, stop) };
    }
    return null;
  });
</script>

{#snippet routeLine(route: Route, index: number)}
  {#each route.directions as direction (`${route.id}-${direction.id}`)}
    {@const isSelected = isDirectionSelected(direction.id)}
    {@const isShown = drawnRouteIds.includes(route.id)}
    {@const opacity = isShown ? (isSelected ? 1 : 0.5) : 0}

    <MapRoute
      coordinates={direction.pathPoints.map((point) => [point.longitude, point.latitude])}
      color={themeManager.tintFor(route)}
      id={`${route.id}-${direction.id}`}
      onclick={() => onRouteTap(route, index)}
      interactive={isShown && view.kind === 'overview'}
      beforeId={circleLayerId(STOPS_ID)}
      {opacity}
      width={5}
    />
  {/each}
{/snippet}

{#snippet timepointMarker(direction: Direction, stop: Stop)}
  <MapMarker
    longitude={stop.location.longitude}
    latitude={stop.location.latitude}
    zIndex={10}
    onclick={() => selectStop(stop.id)}
  >
    <MarkerContent class="flex size-7 items-center justify-center">
      <div
        class="size-3 rounded-[2px] border-2"
        style="background-color: {stopColors?.color}; border-color: {stopColors?.strokeColor}; opacity: {isDirectionSelected(
          direction.id,
        )
          ? 1
          : 0.5}"
      ></div>
    </MarkerContent>
  </MapMarker>
{/snippet}

{#snippet busMarker(bus: Bus)}
  <MapMarker
    longitude={bus.location.longitude}
    latitude={bus.location.latitude}
    zIndex={20}
    onclick={() =>
      (mapManager.selected = selectedBus?.id === bus.id ? null : { type: 'bus', id: bus.id })}
  >
    <BusMarker {bus} isSelected={isDirectionSelected(bus.direction.id)} />
  </MapMarker>
{/snippet}

{#each routes?.data ?? [] as route, i (route.id)}
  {@render routeLine(route, i)}
{/each}

<MapCircleLayer
  id={STOPS_ID}
  circles={stopCircles}
  styles={stopCircleStyles}
  onclick={(id) => {
    const stopId = (id && stopsByCircleId.get(id)?.id) || null;
    if (!stopId) {
      mapManager.selected = null;
      return;
    }
    selectStop(stopId);
  }}
/>

{#each timepointStops as { direction, stop } (`${direction.id}-${stop.id}`)}
  {@render timepointMarker(direction, stop)}
{/each}

{#each busLocations.data ?? [] as bus (bus.id)}
  {@render busMarker(bus)}
{/each}

<!-- The popups can update once more after the selection clears, so they read an item that never goes null. -->
{#each selectedBus ? [selectedBus] : [] as bus (bus.id)}
  <BusPopup {bus} />
{:else}
  {#each selectedStop ? [selectedStop] : [] as { route, stop, estimateStop } (stop.id)}
    <StopPopup {route} {stop} {estimateStop} onclose={() => (mapManager.selected = null)} />
  {/each}
{/each}

{#if trip}
  <PlanMapElements components={trip} />
{/if}

{#if userLocation}
  <MapMarker longitude={userLocation.longitude} latitude={userLocation.latitude} zIndex={30}>
    <MarkerContent>
      <div
        class="relative flex size-5 items-center justify-center rounded-full border-4 bg-white shadow-lg"
      >
        <div
          class="pulse-animation h-full w-full rounded-full bg-blue-400 will-change-transform"
        ></div>
      </div>
    </MarkerContent>
  </MapMarker>
{/if}

<style>
  .pulse-animation {
    animation: pulse-scale 4.5s ease-in-out infinite;
  }

  @keyframes pulse-scale {
    0%,
    100% {
      transform: scale(1);
    }
    50% {
      transform: scale(1.15);
    }
  }
</style>
