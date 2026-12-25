import type { TripItinerary } from '$lib/api/client';
import { useStopSearch, useTripPlan } from '$lib/data/route_planning';
import {
  Deadline,
  MyLocation,
  PlaceType,
  type Location,
  type PlaceSuggestion,
} from '$lib/data/types';
import { Geolocation } from '@capacitor/geolocation';
import { sortBy } from 'lodash-es';
import { DateTime } from 'luxon';
import { Debounced, resource } from 'runed';

type EndpointKey = 'start' | 'end';

const SEARCH_DEBOUNCE_MS = 250;

export enum PlanMessage {
  SEARCH_FAILED = 'Failed to load locations',
  NO_PLACES = 'No locations found',
  SAME_PLACE = 'Start and End locations cannot be the same',
  LOCATION_UNAVAILABLE = 'Location Unavailable. Enable Location permissions in Settings.',
  TRIPS_FAILED = 'Failed to load routes',
  NO_TRIPS = 'No routes found',
}

export type PlanView =
  | { kind: 'my-location' }
  | { kind: 'suggestions'; places: PlaceSuggestion[] }
  | { kind: 'incomplete' }
  | { kind: 'loading' }
  | { kind: 'trips'; trips: TripItinerary[] }
  | { kind: 'message'; text: PlanMessage };

const LOADING: PlanView = { kind: 'loading' };
const message = (text: PlanMessage): PlanView => ({ kind: 'message', text });

class PlanEndpoint {
  location = $state<PlaceSuggestion | null>(null);
  searchTerm = $state('');

  isMyLocation = $derived(this.location?.type === PlaceType.MY_LOCATION);

  select(place: PlaceSuggestion | null) {
    this.location = place;
    this.searchTerm = place?.name ?? '';
  }

  clear() {
    this.location = null;
  }
}

// A position or failure for a choice the user has since changed is dropped instead of applied.
async function currentPosition(signal: AbortSignal): Promise<Location> {
  try {
    const { coords } = await Geolocation.getCurrentPosition({ enableHighAccuracy: true });
    return { latitude: coords.latitude, longitude: coords.longitude };
  } finally {
    // throwIfAborted() needs iOS 15.4, and the app supports iOS 15.0.
    if (signal.aborted) throw new DOMException('Position no longer needed', 'AbortError');
  }
}

/** The searches and lookups behind the plan pages. They live as long as the layout that made them. */
class PlanQueries {
  readonly debouncedSearchTerm: Debounced<string>;
  readonly myLocation;
  readonly suggestions;
  readonly tripPlan;

  constructor(plan: PlanManager) {
    this.debouncedSearchTerm = new Debounced(() => plan.activeSearchTerm, SEARCH_DEBOUNCE_MS);
    this.myLocation = resource(
      () => plan.wantsMyLocation,
      (wanted, _, { signal }) => (wanted ? currentPosition(signal) : Promise.resolve(undefined)),
    );
    this.suggestions = useStopSearch(() => ({ query: this.debouncedSearchTerm.current }));
    this.tripPlan = useTripPlan(() => ({
      ...plan.endpoints,
      date: plan.planTime.toJSDate(),
      deadline: plan.deadline,
    }));
  }
}

class PlanManager {
  start = $state(new PlanEndpoint());
  end = $state(new PlanEndpoint());

  /** The endpoint being searched for, or null while the page shows trips. */
  activeInput = $state<EndpointKey | null>(null);
  planTime = $state<DateTime>(DateTime.now());
  deadline = $state<Deadline>(Deadline.LEAVE_BY);
  selectedPlan = $state<TripItinerary | null>(null);
  shownInstruction = $state<number | null>(null);

  #queries = $state<PlanQueries | null>(null);

  activeSearchTerm = $derived(this.activeInput ? this[this.activeInput].searchTerm : '');
  wantsMyLocation = $derived(this.start.isMyLocation || this.end.isMyLocation);
  #isSamePlace = $derived(
    !!this.start.location && this.start.location.name === this.end.location?.name,
  );

  /** Both ends of the trip, or nulls until they are two different places with known positions. */
  endpoints = $derived.by(() => {
    const origin = this.#located(this.start.location);
    const destination = this.#located(this.end.location);
    return origin && destination && !this.#isSamePlace
      ? { origin, destination }
      : { origin: null, destination: null };
  });

  view = $derived.by((): PlanView => {
    if (!this.#queries) return LOADING;
    return this.activeInput ? this.#searchView(this.#queries) : this.#tripView(this.#queries);
  });

  #searchView({ debouncedSearchTerm, suggestions }: PlanQueries): PlanView {
    if (!this.activeSearchTerm.trim()) return { kind: 'my-location' };
    if (debouncedSearchTerm.current !== this.activeSearchTerm) return LOADING;
    if (suggestions.isError) return message(PlanMessage.SEARCH_FAILED);
    if (!suggestions.data) return LOADING;
    if (suggestions.data.length === 0) return message(PlanMessage.NO_PLACES);
    return { kind: 'suggestions', places: suggestions.data };
  }

  #tripView({ myLocation, tripPlan }: PlanQueries): PlanView {
    if (!this.start.location || !this.end.location) return { kind: 'incomplete' };
    if (this.#isSamePlace) return message(PlanMessage.SAME_PLACE);
    if (this.wantsMyLocation && myLocation.error) return message(PlanMessage.LOCATION_UNAVAILABLE);
    if (!this.endpoints.origin) return LOADING;
    if (tripPlan.isError) return message(PlanMessage.TRIPS_FAILED);
    if (!tripPlan.data) return tripPlan.isPaused ? message(PlanMessage.TRIPS_FAILED) : LOADING;
    if (tripPlan.data.length === 0) return message(PlanMessage.NO_TRIPS);
    return { kind: 'trips', trips: sortBy(tripPlan.data, 'arriveAt') };
  }

  #located(place: PlaceSuggestion | null): PlaceSuggestion | null {
    if (place?.type !== PlaceType.MY_LOCATION) return place;
    const location = this.#queries?.myLocation.current;
    return location ? { ...place, location } : null;
  }

  /** Starts a new plan. Call it while the plan layout mounts, since the searches live with it. */
  open() {
    this.start.select({ ...MyLocation });
    this.end.select(null);
    this.activeInput = null;
    this.planTime = DateTime.now();
    this.deadline = Deadline.LEAVE_BY;
    this.#queries = new PlanQueries(this);
  }

  close() {
    this.#queries = null;
    this.selectedPlan = null;
    this.shownInstruction = null;
  }

  focus(which: EndpointKey) {
    if (this[which].isMyLocation) this[which].searchTerm = '';
    this.edit(which);
  }

  edit(which: EndpointKey) {
    this[which].clear();
    this.activeInput = which;
  }

  selectSuggestion(place: PlaceSuggestion) {
    if (this.activeInput) this[this.activeInput].select(place);
    this.activeInput = null;
  }

  openTrip(trip: TripItinerary) {
    this.selectedPlan = trip;
    this.shownInstruction = null;
  }

  swapLocations() {
    [this.start, this.end] = [this.end, this.start];
    this.activeInput = null;
  }
}

let planManager: PlanManager;

if (import.meta.hot && import.meta.hot.data) {
  if (!import.meta.hot.data.planManager) {
    import.meta.hot.data.planManager = new PlanManager();
  }
  planManager = import.meta.hot.data.planManager;
} else {
  planManager = new PlanManager();
}

export { planManager };
