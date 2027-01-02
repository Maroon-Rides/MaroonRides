<script lang="ts">
  import logoDark from '$lib/assets/logo-dark.svg';
  import logoLight from '$lib/assets/logo-light.svg';
  import Button from '$lib/components/ui/button/button.svelte';
  import { detectStorePlatform, storeUrl } from '$lib/utils/app-store';
  import { Download } from '@lucide/svelte';

  const storePlatform = detectStorePlatform(navigator.userAgent, navigator.maxTouchPoints);
</script>

<header
  data-web-header
  class="fixed inset-x-0 top-0 z-20 flex h-(--web-header-height) items-center justify-between border-b bg-background px-4 dark:bg-card"
>
  <div class="flex items-center gap-2">
    <img src={logoLight} alt="" class="h-8 dark:hidden" />
    <img src={logoDark} alt="" class="hidden h-8 dark:block" />
    <span class="text-lg font-semibold">Maroon Rides</span>
  </div>

  {#if storePlatform}
    <Button href={storeUrl(storePlatform)} class="rounded-full" size="sm">
      <Download />
      Get the App
    </Button>
  {/if}
</header>
