<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import * as Accordion from '$lib/components/ui/accordion';
  import * as BottomSheet from '$lib/components/ui/bottom-sheet';
  import { planManager } from '$lib/managers/plan.manager.svelte';
  import { arrivalLabel, toTimelineSteps } from '$lib/utils/route-planning';
  import { onMount } from 'svelte';
  import StepRow from './StepRow.svelte';

  onMount(() => {
    if (!planManager.selectedPlan) goto('/plan', { replaceState: true });
  });

  const plan = $derived(planManager.selectedPlan);
  const steps = $derived(plan ? toTimelineSteps(plan) : []);
</script>

{#key page.url.pathname}
  <BottomSheet.Root
    initialSnapIndex={0}
    snapPoints={[
      { height: 40, id: 'm' },
      { height: 80, id: 'l' },
    ]}
  >
    {#snippet header()}
      <BottomSheet.Header title="Trip Plan" subtitle={plan ? arrivalLabel(plan) : ''}>
        {#snippet actions()}
          <BottomSheet.CloseButton onclick={() => goto('/plan', { replaceState: true })} />
        {/snippet}
      </BottomSheet.Header>
    {/snippet}

    {#snippet children()}
      <Accordion.Root
        type="single"
        bind:value={
          () => String(planManager.shownInstruction ?? ''),
          (value) => (planManager.shownInstruction = value === '' ? null : Number(value))
        }
        class="px-4 pt-3"
      >
        {#each steps as step, i}
          <StepRow
            value={String(i)}
            icon={step.icon}
            time={step.time}
            content={step.content}
            instructions={step.instructions}
            isLast={i === steps.length - 1}
            isFirst={i === 0}
          />
        {/each}
      </Accordion.Root>
      <p class="mt-2 pb-2 text-center text-xs text-muted-foreground">
        Route Directions provided by Google
      </p>
    {/snippet}
  </BottomSheet.Root>
{/key}
