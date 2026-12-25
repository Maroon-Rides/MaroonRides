import type { TripItinerary } from '$lib/api/client';
import type { Route } from '$lib/data/types';
import { frontPageManager } from '$lib/managers/frontpage.manager.svelte';
import { mapManager } from '$lib/managers/map.manager.svelte';
import { planManager } from '$lib/managers/plan.manager.svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveMapView } from './map-view';

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: () => Promise.resolve({ value: null }) },
}));
vi.mock('@capacitor/geolocation', () => ({ Geolocation: {} }));
vi.mock('$lib/data/route_planning', () => ({}));
vi.mock('$lib/utils/layout', () => ({ sideSheetLayout: { current: false } }));
vi.mock('maplibre-gl', () => ({ default: {} }));

const route = (id: string) =>
  ({ id, routeCode: id, directions: [{ id: `${id}-out` }, { id: `${id}-back` }] }) as Route;
const routes = [route('01'), route('02')];
const trip = { arriveAt: '2026-01-01T10:00' } as TripItinerary;

const view = (id: string, params = {}) =>
  resolveMapView({ route: { id }, params } as never, routes);

beforeEach(() => {
  mapManager.selectedDirectionId = '';
  frontPageManager.selectedTab = 'all';
  planManager.selectedPlan = null;
});

describe('resolveMapView', () => {
  it('draws only the favorites while that tab is selected', () => {
    frontPageManager.selectedTab = 'favorites';
    frontPageManager.favorites = ['02'];

    expect(view('/')).toEqual({ kind: 'overview', routes: [routes[1]] });
  });

  it('keeps the chosen direction on every page of the route', () => {
    mapManager.selectedDirectionId = '01-back';

    expect(view('/route/[id]/alerts', { id: '01' })).toEqual({
      kind: 'route',
      route: routes[0],
      direction: routes[0].directions[1],
    });
  });

  it('starts on the first direction after a choice on another route', () => {
    mapManager.selectedDirectionId = '01-back';

    expect(view('/route/[id]', { id: '02' })).toMatchObject({ direction: { id: '02-out' } });
  });

  it('draws the open trip only on its own page', () => {
    planManager.openTrip(trip);

    expect(view('/plan/selection')).toEqual({ kind: 'trip', plan: trip, step: null });
    expect(view('/plan')).toEqual({ kind: 'overview', routes });
  });
});
