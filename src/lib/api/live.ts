import { API_URL } from '$lib/api/client';
import { io, type Socket } from 'socket.io-client';
import type { components } from './openapi';

const LIVE_PATH = '/api/live';
const MAX_RETRY_DELAY_MS = 10_000;

type Schemas = components['schemas'];
type LiveEvents = Schemas['LiveEvents'];
export type LiveVehicle = Schemas['LiveVehicle'];
export type LiveDeparture = Schemas['LiveDeparture'];

type ServerEvents = { [Name in keyof LiveEvents]: (data: LiveEvents[Name]) => void };

// openapi.json has only the events of the server. This mirrors apps/gateway/controllers/live.go.
interface ClientEvents {
  selectRoute(
    data: { routeId: string | null },
    answer: (problem: Schemas['Problem'] | null) => void,
  ): void;
}

export function createLiveSocket(): Socket<ServerEvents, ClientEvents> {
  return io(API_URL, {
    path: LIVE_PATH,
    transports: ['websocket'],
    autoConnect: false,
    reconnectionDelayMax: MAX_RETRY_DELAY_MS,
  });
}
