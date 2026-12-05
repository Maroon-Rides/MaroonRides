import { describe, expect, it } from 'vitest';
import {
  decayTrajectory,
  overdrag,
  projectedSnapIndex,
  SHEET_SPRING,
  springTrajectory,
  valueAt,
  VelocityTracker,
} from './physics';

const FRAME_MS = 1000 / 120;
const last = <T>(items: T[]) => items[items.length - 1];

/** Reanimated 3's `springOnFrame` for the old app's sheet config, stepped one frame at a time. */
function reanimatedSheetSpring(from: number, to: number, velocity: number) {
  const omega = Math.sqrt(1000 / 3);
  const s = FRAME_MS / 1000;
  let [current, v] = [from, velocity];
  const samples = [{ t: 0, value: from }];
  for (let t = FRAME_MS; t < 4000; t += FRAME_MS) {
    const [x0, v0, envelope] = [to - current, -v, Math.exp(-omega * s)];
    current = to - envelope * (x0 + (v0 + omega * x0) * s);
    v = envelope * (v0 * (s * omega - 1) + s * x0 * omega * omega);
    const overshot = (current > to && from < to) || (current < to && from > to);
    if (overshot || (Math.abs(v) < 10 && Math.abs(to - current) < 10)) break;
    samples.push({ t, value: current });
  }
  return samples;
}

describe('springTrajectory', () => {
  it.each([
    { from: 559, to: 0, velocity: 0 },
    { from: 200, to: 559, velocity: 1800 },
    { from: 300, to: 0, velocity: 600 },
  ])('matches the old @gorhom/bottom-sheet curve from $from to $to', ({ from, to, velocity }) => {
    const ours = springTrajectory(from, to, velocity, SHEET_SPRING);
    const reference = reanimatedSheetSpring(from, to, velocity);
    for (const sample of reference) {
      expect(Math.abs(valueAt(ours, sample.t) - sample.value)).toBeLessThan(0.5);
    }
    expect(last(ours).value).toBe(to);
    expect(last(ours).t - last(reference).t).toBeLessThanOrEqual(FRAME_MS + 0.1);
  });

  it('never overshoots, even when flung past the target', () => {
    const trajectory = springTrajectory(400, 100, -6000, SHEET_SPRING);
    expect(Math.min(...trajectory.map((s) => s.value))).toBe(100);
  });
});

describe('decayTrajectory', () => {
  it('coasts in the direction of the fling and slows to a stop', () => {
    const end = last(decayTrajectory(0, 2000, 0, 10_000)).value;
    expect(end).toBeGreaterThan(500);
    expect(end).toBeLessThan(1001);
  });

  it('bounces back to the edge it runs past', () => {
    const trajectory = decayTrajectory(250, 4000, 0, 300);
    expect(Math.max(...trajectory.map((s) => s.value))).toBeGreaterThan(300);
    expect(last(trajectory).value).toBe(300);
  });
});

describe('projectedSnapIndex', () => {
  const snaps = [600, 300, 0];

  it('picks the nearest snap point when released still', () => {
    expect(projectedSnapIndex(420, 0, snaps)).toBe(1);
  });

  it('carries a flick on to the next snap point', () => {
    expect(projectedSnapIndex(280, -1200, snaps)).toBe(2);
    expect(projectedSnapIndex(320, 1200, snaps)).toBe(0);
  });
});

it('resists over-drag like gorhom', () => {
  expect(overdrag(0)).toBe(0);
  expect(overdrag(100)).toBeCloseTo(2.5 * (Math.sqrt(101) - 1));
  expect(overdrag(-100)).toBe(-overdrag(100));
});

it('reads zero velocity when the pointer paused before lifting', () => {
  const tracker = new VelocityTracker();
  tracker.add(0, 0);
  tracker.add(50, 100);
  expect(tracker.velocity()).toBe(2000);
  tracker.add(300, 100);
  expect(tracker.velocity()).toBe(0);
});
