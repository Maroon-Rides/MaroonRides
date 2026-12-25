import { createLiveSocket, type LiveDeparture, type LiveVehicle } from '$lib/api/live';
import { toTimeEstimate, upcomingEstimates } from '$lib/data/stop_estimates';
import type { TimeEstimate } from '$lib/data/types';
import { ConnectionState, OfflineTracker } from '$lib/sync/offline-tracker.svelte';
import { appLogger } from '$lib/utils/logger';
import { App } from '@capacitor/app';
import { DateTime } from 'luxon';

function slotKey(stopId: string, scheduledAt: DateTime) {
  return `${stopId}|${scheduledAt.toMillis()}`;
}

/** Holds the subscribed route's vehicles and departures, straight from the live socket. */
export class LiveDataManager {
  vehicles = $state.raw<LiveVehicle[]>([]);

  #connection = ConnectionState.IDLE;
  #dropped = false;
  #departures = $state.raw<LiveDeparture[] | null>(null);

  /** Whether the subscribed route's departures have arrived over a connected socket. */
  readonly isLive = $derived(this.#departures !== null);

  readonly #departuresBySlot = $derived(
    new Map(
      (this.#departures ?? []).map((d) => [slotKey(d.stopId, DateTime.fromISO(d.scheduledAt)), d]),
    ),
  );

  #routeId: string | null = null;

  readonly #offline = new OfflineTracker();
  readonly #socket = createLiveSocket();

  /** Whether the live socket has been unreachable for long enough to tell the rider. */
  get isOffline() {
    return this.#offline.isOffline;
  }

  /** Opens the socket and keeps it open while the app is in the foreground. */
  connect(onReconnected: () => void) {
    if (this.#connection !== ConnectionState.IDLE) return;

    this.#socket.on('connect', () => {
      this.#setConnection(ConnectionState.CONNECTED);
      this.#selectRoute();
      if (this.#dropped) onReconnected();
      this.#dropped = false;
    });
    this.#socket.on('disconnect', (reason) => {
      appLogger.i(`Live socket disconnected: ${reason}`);
      // The client also reports an attempt that fails after the transport opened.
      if (this.#connection !== ConnectionState.CONNECTED) return;
      this.#dropped = true;
      this.#setConnection(ConnectionState.RECONNECTING);
    });
    this.#socket.on('connect_error', (error) =>
      appLogger.w(`Live socket cannot connect: ${error.message}`),
    );
    this.#socket.on('RouteVehiclesV1', ({ routeId, vehicles }) => {
      if (routeId === this.#routeId) this.vehicles = vehicles;
    });
    this.#socket.on('RouteDeparturesV1', ({ routeId, departures }) => {
      if (routeId === this.#routeId) this.#departures = departures;
    });

    App.addListener('pause', () => this.#pause());
    App.addListener('resume', () => this.#resume());

    this.#setConnection(ConnectionState.CONNECTING);
    this.#socket.connect();
  }

  subscribe(routeId: string | null) {
    if (routeId === this.#routeId) return;
    this.#routeId = routeId;
    this.#clear();
    this.#selectRoute();
  }

  /** Upcoming departures at a stop, soonest first. */
  estimatesFor(stopId: string): TimeEstimate[] {
    return upcomingEstimates(
      (this.#departures ?? [])
        .filter((d) => d.stopId === stopId && !d.isCancelled)
        .map((d) => toTimeEstimate(DateTime.fromISO(d.scheduledAt), d.estimatedAt)),
    );
  }

  /** The live departure for one scheduled time at a stop, if the server sent one. */
  departureAt(stopId: string, scheduledAt: DateTime) {
    return this.#departuresBySlot.get(slotKey(stopId, scheduledAt));
  }

  #pause() {
    this.#dropped = false;
    this.#setConnection(ConnectionState.PAUSED);
    this.#socket.disconnect();
  }

  #resume() {
    if (this.#connection !== ConnectionState.PAUSED) return;
    this.#setConnection(ConnectionState.RECONNECTING);
    this.#socket.connect();
  }

  #selectRoute() {
    // The client keeps an event that it cannot send, and `connect` selects the route in any case.
    if (!this.#socket.connected) return;
    this.#socket.emit('selectRoute', { routeId: this.#routeId }, (problem) => {
      if (problem) appLogger.e(`Route selection failed: ${problem.detail}`);
    });
  }

  #setConnection(state: ConnectionState) {
    this.#connection = state;
    this.#offline.update(state);

    if (state !== ConnectionState.CONNECTED) this.#clear();
  }

  #clear() {
    this.vehicles = [];
    this.#departures = null;
  }
}

// Persist liveDataManager across Svelte HMRs
let liveDataManager: LiveDataManager;

if (import.meta.hot && import.meta.hot.data) {
  if (!import.meta.hot.data.liveDataManager) {
    import.meta.hot.data.liveDataManager = new LiveDataManager();
  }
  liveDataManager = import.meta.hot.data.liveDataManager;
} else {
  liveDataManager = new LiveDataManager();
}

export { liveDataManager };
