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
  import { throttle } from 'lodash-es';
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

  const DEFAULT_SNAP_POINTS: SnapPoint[] = [
    { height: 20, id: 's' },
    { height: 40, id: 'm' },
    { height: 80, id: 'l' },
  ];
  const RESIZE_THROTTLE_MS = 100;

  let {
    ref = $bindable(null),
    class: className,
    children,
    header,
    snapPoints = DEFAULT_SNAP_POINTS,
    initialSnapIndex = 0,
    enableTransitions = true,
    onSnapChange,
    ...restProps
  }: Props = $props();

  const sheet = new SheetManager(() => ({ snapPoints, initialSnapIndex, onSnapChange }));

  let rootRef: HTMLDivElement | null = $state(null);
  let frameRef: HTMLDivElement | null = $state(null);
  let contentRef: HTMLDivElement | null = $state(null);
  let innerRef: HTMLDivElement | null = $state(null);

  setContext<BottomSheetContext>('bottom-sheet', {
    snapTo: (index) => sheet.snapTo(index),
    collapse: sheet.collapse,
  });

  onNavigate((navigation) => {
    if (navigation.to?.url.pathname === navigation.from?.url.pathname) return;
    sheet.exitAsGhost();
  });

  const nonPassive = (type: 'wheel' | 'click', handler: (e: never) => void, capture = false) => {
    return (node: HTMLElement) => {
      const listener = handler as EventListener;
      node.addEventListener(type, listener, { passive: false, capture });
      return () => node.removeEventListener(type, listener, { capture });
    };
  };

  onMount(() => {
    sheet.attach({ root: rootRef!, frame: frameRef!, content: contentRef!, inner: innerRef! });
    sheet.measureViewport();
    sheet.measureContent();
    sheet.enter(enableTransitions);

    const resizeObserver = new ResizeObserver(() => sheet.measureContent());
    resizeObserver.observe(contentRef!);
    resizeObserver.observe(innerRef!);

    const onResize = throttle(() => sheet.measureViewport(), RESIZE_THROTTLE_MS);
    const onVisibilityChange = () => {
      if (document.hidden) sheet.cancelGesture();
    };

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      onResize.cancel();
      sheet.detach();
    };
  });
</script>

<div
  bind:this={rootRef}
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
  onpointercancel={(e) => sheet.onPointerCancel(e)}
  {@attach nonPassive('click', sheet.onClickCapture, true)}
  {...restProps}
>
  <div
    bind:this={frameRef}
    class="flex w-full touch-none flex-col will-change-transform"
    {@attach nonPassive('wheel', sheet.onWheel)}
    style:height="{sheet.frameHeight}px"
  >
    <Card.Root
      bind:ref
      class="pointer-events-auto flex h-full flex-col overflow-hidden rounded-b-none pt-2 pb-0"
    >
      <div
        class="shrink-0 cursor-grab active:cursor-grabbing"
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
        bind:this={contentRef}
        class="relative flex-1 overflow-hidden"
        role="region"
        tabindex="-1"
        aria-label="Sheet content"
        onpointerdown={(e) => sheet.onPointerDown(e, false)}
      >
        <div
          bind:this={innerRef}
          class="min-h-full will-change-transform"
          style:padding-bottom="{sheet.safeAreaBottom}px"
        >
          {@render children?.()}
        </div>
      </div>
    </Card.Root>
  </div>
</div>
