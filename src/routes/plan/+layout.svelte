<script lang="ts">
  import { planManager } from '$lib/managers/plan.manager.svelte';
  import { onDestroy } from 'svelte';

  let { children } = $props();

  planManager.open();
  onDestroy(() => planManager.close());
</script>

{@render children()}
