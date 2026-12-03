import {
  EstimateSource,
  type Direction,
  type Route,
  type Stop,
  type TimeEstimate,
} from '$lib/data/types';
import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import {
  departureStop,
  estimateStatusMessage,
  EstimateMessage,
  resolveStopEstimates,
  toTimeEstimate,
  upcomingEstimates,
  type StopEstimateInputs,
} from './stop_estimates';

const estimate: TimeEstimate = {
  scheduledTime: DateTime.fromISO('2026-10-10T12:00:00'),
  estimatedTime: null,
  isRealTime: false,
};

const inputs = (overrides: Partial<StopEstimateInputs>): StopEstimateInputs => ({
  hasTimetable: false,
  timetablesCurrent: true,
  isLive: false,
  scheduled: [],
  live: [],
  ...overrides,
});

describe('resolveStopEstimates', () => {
  it('shows scheduled times when the stop has a timetable today', () => {
    expect(resolveStopEstimates(inputs({ hasTimetable: true, scheduled: [estimate] }))).toEqual({
      source: EstimateSource.SCHEDULE,
      estimates: [estimate],
    });
  });

  it('shows no departures when current timetables have nothing for the stop today', () => {
    expect(resolveStopEstimates(inputs({}))).toEqual({
      source: EstimateSource.SCHEDULE,
      estimates: [],
    });
  });

  it('is unavailable when the timetables are out of date', () => {
    expect(resolveStopEstimates(inputs({ timetablesCurrent: false }))).toEqual({
      source: EstimateSource.UNAVAILABLE,
      estimates: [],
    });
  });

  it('falls back to the live feed for a stop with no timetable', () => {
    expect(
      resolveStopEstimates(inputs({ timetablesCurrent: false, isLive: true, live: [estimate] })),
    ).toEqual({ source: EstimateSource.LIVE, estimates: [estimate] });
  });
});

describe('upcomingEstimates', () => {
  const now = DateTime.fromISO('2026-10-10T12:00:00');
  const at = (time: string, estimatedAt: string | null = null) =>
    toTimeEstimate(
      DateTime.fromISO(`2026-10-10T${time}`),
      estimatedAt && `2026-10-10T${estimatedAt}`,
    );

  it('keeps a bus that left under a minute ago', () => {
    expect(upcomingEstimates([at('11:59:30')], now)).toHaveLength(1);
    expect(upcomingEstimates([at('11:58:59')], now)).toHaveLength(0);
  });

  it('orders by live estimate when there is one', () => {
    const late = at('12:01', '12:10');
    const onTime = at('12:05');
    expect(upcomingEstimates([late, onTime], now)).toEqual([onTime, late]);
  });
});

describe('estimateStatusMessage', () => {
  const live = (estimatedAt: string | null) => ({
    source: EstimateSource.LIVE,
    estimates: [toTimeEstimate(DateTime.fromISO('2026-10-10T12:00:00'), estimatedAt)],
  });

  it('explains an empty list', () => {
    expect(estimateStatusMessage({ source: EstimateSource.UNAVAILABLE, estimates: [] })).toBe(
      EstimateMessage.UNAVAILABLE,
    );
    expect(estimateStatusMessage({ source: EstimateSource.LIVE, estimates: [] })).toBe(
      EstimateMessage.NO_DEPARTURES,
    );
  });

  it('says when scheduled times are shown', () => {
    const scheduled = { source: EstimateSource.SCHEDULE, estimates: [estimate] };
    expect(estimateStatusMessage(scheduled)).toBe(EstimateMessage.SCHEDULED);
  });

  it('reports how far the next live bus is off schedule', () => {
    expect(estimateStatusMessage(live('2026-10-10T12:03:00'))).toBe('3 min late');
    expect(estimateStatusMessage(live('2026-10-10T11:58:00'))).toBe('2 min early');
    expect(estimateStatusMessage(live(null))).toBe(EstimateMessage.ON_TIME);
  });
});

describe('departureStop', () => {
  const stop = (id: string, isLastOnDirection = false): Stop => ({
    id,
    name: id,
    location: { latitude: 0, longitude: 0 },
    amenities: [],
    isTimepoint: true,
    isLastOnDirection,
  });
  const direction = (id: string, stops: Stop[]): Direction => ({
    id,
    name: id,
    pathPoints: [],
    stops,
    isOnlyDirection: false,
  });
  const route = (directions: Direction[], isLoop = true): Route => ({
    id: 'route',
    name: 'route',
    routeCode: '04',
    lightColor: '',
    darkColor: '',
    directions,
    bounds: [],
    isLoop,
  });

  const mscArrival = stop('msc-arrival', true);
  const mscDeparture = stop('msc-departure');
  const outbound = direction('outbound', [stop('fish-pond'), mscArrival]);
  const inbound = direction('inbound', [mscDeparture, stop('fish-pond', true)]);

  it('uses the next direction’s first stop for the end of a loop', () => {
    expect(departureStop(route([outbound, inbound]), outbound, mscArrival)).toBe(mscDeparture);
  });

  it('wraps to its own first stop on a single-direction loop', () => {
    const first = stop('first');
    const last = stop('last', true);
    const loop = direction('loop', [first, last]);
    expect(departureStop(route([loop]), loop, last)).toBe(first);
  });

  it('keeps the stop when it is not the end of a loop', () => {
    expect(departureStop(route([outbound, inbound], false), outbound, mscArrival)).toBe(mscArrival);
    expect(departureStop(route([outbound, inbound]), inbound, mscDeparture)).toBe(mscDeparture);
  });
});
