<script lang="ts" module>
  export type BottomSheetContext = {
    snapTo: (index: number) => void;
    collapse: () => void;
  };
</script>

<script lang="ts">
  import { onNavigate } from '$app/navigation';
  import * as Card from '$lib/components/ui/card';
  import { cn, type WithElementRef } from '$lib/utils.js';
  import { SIDE_SHEET_GUTTER_PX, SIDE_SHEET_WIDTH_PX, sideSheetLayout } from '$lib/utils/layout';
  import { onMount, setContext, type Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { SheetManager, type SnapPoint } from './sheet.manager.svelte';

  type Props = WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    snapPoints?: SnapPoint[];
    initialSnapIndex?: number;
    enableTransitions?: boolean;
    onSnapChange?: (index: number, snapPoint: SnapPoint) => void;
    header?: Snippet;
  };

  let {
    ref = $bindable(null),
    class: className,
    children,
    header,
    snapPoints = [
      { height: 20, id: 's' },
      { height: 40, id: 'm' },
      { height: 80, id: 'l' },
    ],
    initialSnapIndex = 0,
    enableTransitions = true,
    onSnapChange,
    ...restProps
  }: Props = $props();

  const sheet = new SheetManager(() => ({ snapPoints, initialSnapIndex, onSnapChange }));

  let root: HTMLDivElement;
  let frame: HTMLDivElement;
  let content: HTMLDivElement;
  let inner: HTMLDivElement;

  setContext<BottomSheetContext>('bottom-sheet', {
    snapTo: sheet.snapTo,
    collapse: sheet.collapse,
  });

  onNavigate(({ from, to }) => {
    if (to?.url.pathname !== from?.url.pathname) sheet.exitAsGhost();
  });

  /** Svelte registers wheel listeners as passive, which would ignore preventDefault. */
  const listen = (type: string, handler: (e: never) => void, capture = false) => {
    return (node: HTMLElement) => {
      node.addEventListener(type, handler as EventListener, { passive: false, capture });
      return () => node.removeEventListener(type, handler as EventListener, { capture });
    };
  };

  onMount(() => {
    sheet.attach({ root, frame, content, inner });
    sheet.measureViewport();
    sheet.measureContent();
    sheet.enter(enableTransitions);

    const resizeObserver = new ResizeObserver(() => sheet.measureContent());
    resizeObserver.observe(content);
    resizeObserver.observe(inner);
    return () => {
      resizeObserver.disconnect();
      sheet.detach();
    };
  });
</script>

<svelte:window onresize={() => sheet.measureViewport()} />
<svelte:document onvisibilitychange={() => document.hidden && sheet.cancelGesture()} />

<div
  bind:this={root}
  class={cn(
    'pointer-events-none fixed bottom-0 z-50 flex flex-col',
    !sideSheetLayout.current && 'inset-x-0',
    className,
  )}
  style:left={sideSheetLayout.current
    ? `calc(env(safe-area-inset-left) + ${SIDE_SHEET_GUTTER_PX}px)`
    : undefined}
  style:width={sideSheetLayout.current ? `${SIDE_SHEET_WIDTH_PX}px` : undefined}
  onpointermove={(e) => sheet.onPointerMove(e)}
  onpointerup={(e) => sheet.onPointerUp(e)}
  onpointercancel={sheet.cancelGesture}
  {@attach listen('click', sheet.onClickCapture, true)}
  {...restProps}
>
  <div
    bind:this={frame}
    class="flex w-full touch-none flex-col will-change-transform"
    style:height="calc({sheet.maxSnapPx}px + env(safe-area-inset-bottom))"
    {@attach listen('wheel', sheet.onWheel)}
  >
    <Card.Root
      bind:ref
      class="pointer-events-auto flex h-full flex-col overflow-hidden rounded-b-none pt-0 pb-0"
    >
      <div
        class="shrink-0 cursor-grab pt-2 active:cursor-grabbing"
        role="button"
        tabindex="0"
        aria-label="Drag to resize"
        onpointerdown={(e) => sheet.onPointerDown(e, true)}
      >
        <div class="mb-2 flex w-full items-center justify-center">
          <div class="h-1 w-[8%] rounded-full bg-muted-foreground/20"></div>
        </div>
        {@render header?.()}
      </div>

      <!-- Scrolls with translateY instead of native overflow -->
      <div
        bind:this={content}
        class="relative flex-1 overflow-hidden"
        role="region"
        tabindex="-1"
        aria-label="Sheet content"
        onpointerdown={(e) => sheet.onPointerDown(e, false)}
      >
        <div
          bind:this={inner}
          class="min-h-full pb-[env(safe-area-inset-bottom)] will-change-transform"
        >
          {@render children?.()}
        </div>
      </div>
    </Card.Root>
  </div>
</div>
