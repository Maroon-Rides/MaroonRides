import type { TripItinerary } from '$lib/api/client';
import type { Direction, Route } from '$lib/data/types';
import { mapManager } from '$lib/managers/map.manager.svelte';
import { planManager } from '$lib/managers/plan.manager.svelte';
import type { Page } from '@sveltejs/kit';

const ROUTE_PAGES = '/route/[id]';
const TRIP_PAGE = '/plan/selection';

/** What the map shows. It always follows from the open page, so no page has to set it or undo it. */
export type MapView =
  | { kind: 'overview'; routes: Route[] }
  | { kind: 'route'; route: Route; direction: Direction | undefined }
  | { kind: 'trip'; plan: TripItinerary; step: number | null };

type OpenPage = Pick<Page, 'route' | 'params'>;

export function openRouteId({ route, params }: OpenPage): string | null {
  return route.id?.startsWith(ROUTE_PAGES) ? (params.id ?? null) : null;
}

export function resolveMapView(page: OpenPage, routes: Route[], shownRoutes: Route[]): MapView {
  if (page.route.id === TRIP_PAGE && planManager.selectedPlan) {
    return { kind: 'trip', plan: planManager.selectedPlan, step: planManager.shownInstruction };
  }

  const routeId = openRouteId(page);
  const route = routeId && routes.find(({ id }) => id === routeId);
  if (route) {
    const linked = route.directions.find(({ id }) => id === page.params.direction);
    return { kind: 'route', route, direction: linked ?? mapManager.directionOn(route) };
  }

  return { kind: 'overview', routes: shownRoutes };
}
