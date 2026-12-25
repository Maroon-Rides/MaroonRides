import { PlaceType, type PlaceSuggestion } from '$lib/data/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanMessage, planManager } from './plan.manager.svelte';

const mocks = vi.hoisted(() => ({
  settledTerm: null as string | null,
  myLocation: {} as { current?: object; error?: Error },
  suggestions: {} as object,
  tripPlan: {} as object,
  locate: (_wanted: boolean, _was: boolean, _context: { signal: AbortSignal }): unknown => null,
  getCurrentPosition: vi.fn(),
}));

vi.mock('@capacitor/geolocation', () => ({
  Geolocation: { getCurrentPosition: mocks.getCurrentPosition },
}));
vi.mock('$lib/data/route_planning', () => ({
  useStopSearch: () => mocks.suggestions,
  useTripPlan: () => mocks.tripPlan,
}));
vi.mock('runed', () => ({
  resource: (_: unknown, locate: typeof mocks.locate) => {
    mocks.locate = locate;
    return mocks.myLocation;
  },
  Debounced: class {
    constructor(private readonly term: () => string) {}
    get current() {
      return mocks.settledTerm ?? this.term();
    }
  },
}));

const place = (name: string): PlaceSuggestion => ({
  id: name,
  name,
  description: '',
  type: PlaceType.STOP,
  location: { latitude: 30, longitude: -96 },
});

function choose(which: 'start' | 'end', name: string) {
  planManager.focus(which);
  planManager.selectSuggestion(place(name));
}

beforeEach(() => {
  mocks.settledTerm = null;
  mocks.myLocation = {};
  mocks.suggestions = { data: [] };
  mocks.tripPlan = {};
  planManager.open();
});

describe('PlanManager view', () => {
  it('waits for a second place without loading', () => {
    planManager.focus('start');
    planManager.start.searchTerm = 'MSC';
    mocks.settledTerm = 'MSC';
    planManager.selectSuggestion(place('MSC'));

    expect(planManager.view).toEqual({ kind: 'incomplete' });
  });

  it('offers My Location as soon as the search is emptied', () => {
    planManager.focus('start');
    mocks.settledTerm = 'MSC';

    expect(planManager.view).toEqual({ kind: 'my-location' });
  });

  it('loads until the typed search settles', () => {
    planManager.focus('end');
    planManager.end.searchTerm = 'MSC';
    mocks.settledTerm = 'MS';

    expect(planManager.view).toEqual({ kind: 'loading' });
  });

  it('searches when a chosen place is edited without a new focus', () => {
    choose('start', 'MSC');
    planManager.start.searchTerm = 'MS';
    planManager.edit('start');

    expect(planManager.view).toEqual({ kind: 'message', text: PlanMessage.NO_PLACES });
  });

  it('asks for no trip between the same place', () => {
    choose('start', 'MSC');
    choose('end', 'MSC');

    expect(planManager.view).toEqual({ kind: 'message', text: PlanMessage.SAME_PLACE });
    expect(planManager.endpoints).toEqual({ origin: null, destination: null });
  });

  it('asks for no trip until the position is known', () => {
    choose('end', 'MSC');

    expect(planManager.view).toEqual({ kind: 'loading' });
    expect(planManager.endpoints.origin).toBeNull();
  });

  it('reports a position that cannot be read', () => {
    choose('end', 'MSC');
    mocks.myLocation.error = new Error('denied');

    expect(planManager.view).toEqual({ kind: 'message', text: PlanMessage.LOCATION_UNAVAILABLE });
  });

  it('drops a failed position that is no longer wanted', async () => {
    mocks.getCurrentPosition.mockRejectedValue(new Error('denied'));

    await expect(mocks.locate(true, false, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('reports a request that waits for the network', () => {
    mocks.tripPlan = { isPaused: true };
    planManager.open();
    choose('start', 'MSC');
    choose('end', 'Blocker');

    expect(planManager.view).toEqual({ kind: 'message', text: PlanMessage.TRIPS_FAILED });
  });

  it('lists the earliest arrival first', () => {
    mocks.tripPlan = { data: [{ arriveAt: '2026-01-01T10:00' }, { arriveAt: '2026-01-01T09:00' }] };
    planManager.open();
    choose('start', 'MSC');
    choose('end', 'Blocker');

    expect(planManager.view).toMatchObject({
      kind: 'trips',
      trips: [{ arriveAt: '2026-01-01T09:00' }, { arriveAt: '2026-01-01T10:00' }],
    });
  });
});
