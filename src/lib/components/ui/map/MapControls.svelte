<script lang="ts">
  import { LocateState, mapManager } from '$lib/managers/map.manager.svelte';
  import { cn } from '$lib/utils.js';
  import { Geolocation } from '@capacitor/geolocation';
  import { Locate, LocateFixed } from '@lucide/svelte';
  import { getContext } from 'svelte';
  import Button from '../button/button.svelte';
  import Spinner from '../spinner/spinner.svelte';
  import type { MapContext } from './Map.svelte';
  interface Props {
    position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    showZoom?: boolean;
    showCompass?: boolean;
    showLocate?: boolean;
    showFullscreen?: boolean;
    class?: string;
    onlocate?: (coords: { longitude: number; latitude: number }) => void;
  }

  let { position = 'top-right', class: className, onlocate }: Props = $props();

  const mapCtx = getContext<MapContext>('map');

  const loaded = $derived(mapCtx.isLoaded());

  const positionClasses = {
    'top-left': 'top-[calc(env(safe-area-inset-top)+var(--web-header-height)+8px)] left-2',
    'top-right': 'top-[calc(env(safe-area-inset-top)+var(--web-header-height)+8px)] right-2',
    'bottom-left': 'bottom-2 left-2',
    'bottom-right': 'bottom-10 right-2',
  };

  async function handleLocate() {
    const map = mapCtx.getMap();
    if (!map || mapManager.locate === LocateState.LOCATING) return;

    mapManager.locate = LocateState.LOCATING;

    try {
      const location = await Geolocation.getCurrentPosition();
      const coords = {
        longitude: location.coords.longitude,
        latitude: location.coords.latitude,
      };

      const bounds = mapCtx.getBounds();
      if (bounds && !bounds.contains([coords.longitude, coords.latitude])) {
        mapManager.locate = LocateState.IDLE;
        alert('Your location is outside of College Station and cannot be shown on the map.');
        return;
      }

      map.flyTo({
        center: [coords.longitude, coords.latitude - 0.003], // offset to account for UI
        zoom: 15,
        duration: 750,
        bearing: 0,
      });
      mapManager.locate = LocateState.CENTERED;

      onlocate?.(coords);
    } catch (error) {
      mapManager.locate = LocateState.IDLE;
      console.error('Error requesting location permissions:', error);
    }
  }
</script>

{#if loaded}
  <div class={cn('absolute z-50 flex flex-col gap-1.5', positionClasses[position], className)}>
    <Button
      variant="outline"
      size="icon-xl"
      onclick={handleLocate}
      disabled={!mapCtx.getBounds()}
      aria-label="Locate"
      class="dark:bg-card"
    >
      {#if mapManager.locate === LocateState.LOCATING}
        <Spinner class="size-6" />
      {:else if mapManager.locate === LocateState.CENTERED}
        <LocateFixed class="size-6 stroke-muted-foreground" />
      {:else}
        <Locate class="size-6 stroke-muted-foreground" />
      {/if}
    </Button>
  </div>
{/if}
