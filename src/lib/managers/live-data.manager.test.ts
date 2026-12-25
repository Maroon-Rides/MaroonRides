import { EventEmitter } from 'node:events';
import { RECONNECT_GRACE_MS } from '$lib/sync/offline-tracker.svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveDataManager } from './live-data.manager.svelte';

const ROUTE = 'route-a';
const OTHER_ROUTE = 'route-b';

class FakeSocket {
  connected = false;
  readonly selected: (string | null)[] = [];
  readonly connect = vi.fn();
  readonly #events = new EventEmitter();

  on(event: string, listener: (data: unknown) => void) {
    this.#events.on(event, listener);
  }

  emit(_event: string, { routeId }: { routeId: string | null }) {
    this.selected.push(routeId);
  }

  receive(event: string, data?: unknown) {
    this.#events.emit(event, data);
  }

  open() {
    this.connected = true;
    this.receive('connect');
  }

  drop() {
    this.connected = false;
    this.receive('disconnect', 'transport close');
  }

  /** The transport opens and closes before the socket connects, which socket.io-client reports like this. */
  failAttempt() {
    this.receive('disconnect', 'transport close');
  }

  disconnect() {
    if (this.connected) this.drop();
  }
}

const mocks = vi.hoisted(() => ({
  socket: null as unknown,
  appListeners: new Map<string, () => void>(),
}));
let socket: FakeSocket;

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (event: string, listener: () => void) => mocks.appListeners.set(event, listener),
  },
}));
vi.mock('$lib/api/live', () => ({ createLiveSocket: () => mocks.socket }));

const onReconnected = vi.fn();

function startedManager() {
  const manager = new LiveDataManager();
  manager.subscribe(ROUTE);
  manager.connect(onReconnected);
  return manager;
}

function connectedManager() {
  const manager = startedManager();
  socket.open();
  return manager;
}

beforeEach(() => {
  socket = new FakeSocket();
  mocks.socket = socket;
  onReconnected.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('LiveDataManager', () => {
  it('selects the route again after each connect', () => {
    connectedManager();
    socket.drop();
    socket.open();

    expect(socket.selected).toEqual([ROUTE, ROUTE]);
  });

  it('selects only the latest route when the rider changes it without a connection', () => {
    const manager = connectedManager();
    socket.drop();
    manager.subscribe(OTHER_ROUTE);
    socket.open();

    expect(socket.selected).toEqual([ROUTE, OTHER_ROUTE]);
  });

  it('ignores late data of the previous route', () => {
    const manager = connectedManager();
    manager.subscribe(OTHER_ROUTE);
    socket.receive('RouteVehiclesV1', { routeId: OTHER_ROUTE, vehicles: [{ id: 'new' }] });
    socket.receive('RouteVehiclesV1', { routeId: ROUTE, vehicles: [{ id: 'late' }] });

    expect(manager.vehicles).toEqual([{ id: 'new' }]);
  });

  it('removes the live data when the connection drops', () => {
    const manager = connectedManager();
    socket.receive('RouteVehiclesV1', { routeId: ROUTE, vehicles: [{ id: 'bus' }] });
    socket.receive('RouteDeparturesV1', { routeId: ROUTE, departures: [] });
    socket.drop();

    expect(manager.vehicles).toEqual([]);
    expect(manager.isLive).toBe(false);
  });

  it('reports a reconnect only when a connection that dropped is back', () => {
    startedManager();
    socket.failAttempt();
    socket.open();
    mocks.appListeners.get('pause')!();
    mocks.appListeners.get('resume')!();
    socket.failAttempt();
    socket.open();
    expect(onReconnected).not.toHaveBeenCalled();

    socket.drop();
    socket.failAttempt();
    expect(onReconnected).not.toHaveBeenCalled();
    socket.open();
    expect(onReconnected).toHaveBeenCalledOnce();
  });

  it('is offline after the grace time, also when attempts fail during it', () => {
    vi.useFakeTimers();
    const manager = connectedManager();
    socket.drop();
    vi.advanceTimersByTime(RECONNECT_GRACE_MS - 1);
    socket.failAttempt();
    expect(manager.isOffline).toBe(false);
    vi.advanceTimersByTime(1);

    expect(manager.isOffline).toBe(true);
  });

  it('connects again on resume, but only after a pause', () => {
    const manager = connectedManager();
    socket.receive('RouteDeparturesV1', { routeId: ROUTE, departures: [] });
    mocks.appListeners.get('resume')!();
    expect(manager.isLive).toBe(true);
    expect(socket.connect).toHaveBeenCalledTimes(1);

    mocks.appListeners.get('pause')!();
    mocks.appListeners.get('resume')!();
    expect(socket.connect).toHaveBeenCalledTimes(2);
  });
});
