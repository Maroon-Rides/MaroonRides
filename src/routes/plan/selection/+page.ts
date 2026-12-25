import { planManager } from '$lib/managers/plan.manager.svelte';
import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = () => {
  if (!planManager.selectedPlan) redirect(307, '/plan');
};
