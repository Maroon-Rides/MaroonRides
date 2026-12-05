import { describe, expect, it } from 'vitest';
import {
  decayTrajectory,
  EDGE_SPRING,
  overdrag,
  projectedSnapIndex,
  rubberband,
  SHEET_SPRING,
  springTrajectory,
  valueAt,
  VelocityTracker,
} from './physics';

const last = <T>(items: T[]) => items[items.length - 1];

describe('springTrajectory', () => {
  it('ends exactly on the target', () => {
    const trajectory = springTrajectory(400, 100, 0, SHEET_SPRING);
    expect(trajectory[0]).toEqual({ t: 0, value: 400 });
    expect(last(trajectory).value).toBe(100);
  });

  it('never overshoots a clamped target, even when flung past it', () => {
    const trajectory = springTrajectory(400, 100, -6000, SHEET_SPRING);
    expect(Math.min(...trajectory.map((s) => s.value))).toBeGreaterThanOrEqual(100);
  });

  it('settles sooner when released toward the target', () => {
    const still = last(springTrajectory(400, 100, 0, SHEET_SPRING)).t;
    const flung = last(springTrajectory(400, 100, -3000, SHEET_SPRING)).t;
    expect(flung).toBeLessThan(still);
  });

  it('keeps moving with the release velocity before turning back', () => {
    const trajectory = springTrajectory(100, 100, 1500, EDGE_SPRING);
    expect(Math.max(...trajectory.map((s) => s.value))).toBeGreaterThan(110);
    expect(last(trajectory).value).toBe(100);
  });

  it('samples at least once per 120Hz frame', () => {
    const trajectory = springTrajectory(800, 0, 0, SHEET_SPRING);
    const gaps = trajectory.slice(1).map((s, i) => s.t - trajectory[i].t);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1000 / 120 + 1);
  });
});

describe('decayTrajectory', () => {
  it('coasts in the direction of the fling and slows to a stop', () => {
    const trajectory = decayTrajectory(0, 2000, 0, 10_000);
    const end = last(trajectory).value;
    expect(end).toBeGreaterThan(500);
    expect(end).toBeLessThan(1001);
  });

  it('bounces back to the edge it runs past', () => {
    const trajectory = decayTrajectory(250, 4000, 0, 300);
    expect(Math.max(...trajectory.map((s) => s.value))).toBeGreaterThan(300);
    expect(last(trajectory).value).toBe(300);
  });
});

describe('valueAt', () => {
  it('interpolates between samples and holds the ends', () => {
    const trajectory = [
      { t: 0, value: 0 },
      { t: 10, value: 100 },
    ];
    expect(valueAt(trajectory, 5)).toBe(50);
    expect(valueAt(trajectory, -1)).toBe(0);
    expect(valueAt(trajectory, 20)).toBe(100);
  });
});

describe('rubberband', () => {
  it('gives less and less as the pull grows', () => {
    const near = rubberband(50, 800);
    const far = rubberband(500, 800);
    expect(near).toBeLessThan(50);
    expect(far - near).toBeLessThan(450);
    expect(rubberband(1e9, 800)).toBeLessThan(800);
  });

  it('keeps the direction of the pull', () => {
    expect(rubberband(-100, 800)).toBe(-rubberband(100, 800));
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

describe('VelocityTracker', () => {
  it('reports px/s over recent movement', () => {
    const tracker = new VelocityTracker();
    tracker.add(0, 0);
    tracker.add(50, 100);
    expect(tracker.velocity()).toBe(2000);
  });

  it('reads zero when the pointer paused before lifting', () => {
    const tracker = new VelocityTracker();
    tracker.add(0, 0);
    tracker.add(20, 100);
    tracker.add(300, 100);
    expect(tracker.velocity()).toBe(0);
  });
});

/** Reanimated 3's `springOnFrame`, stepped one display frame at a time from its current state. */
function reanimatedSpring(from: number, to: number, velocity: number, frameMs: number) {
  const { stiffness: k, mass: m } = SHEET_SPRING;
  const omega0 = Math.sqrt(k / m);
  let current = from;
  let v = velocity;
  const samples = [{ t: 0, value: from }];
  for (let t = frameMs; t < 4000; t += frameMs) {
    const s = frameMs / 1000;
    const x0 = to - current;
    const v0 = -v;
    const envelope = Math.exp(-omega0 * s);
    current = to - envelope * (x0 + (v0 + omega0 * x0) * s);
    v = envelope * (v0 * (s * omega0 - 1) + s * x0 * omega0 * omega0);
    const overshot = (current > to && from < to) || (current < to && from > to);
    if (overshot || (Math.abs(v) < 10 && Math.abs(to - current) < 10)) {
      samples.push({ t, value: to });
      return samples;
    }
    samples.push({ t, value: current });
  }
  return samples;
}

describe('matches the old @gorhom/bottom-sheet curve', () => {
  const cases = [
    { name: 'snap up from rest', from: 559, to: 0, velocity: 0 },
    { name: 'snap down with a flick', from: 200, to: 559, velocity: 1800 },
    { name: 'snap against the flick', from: 300, to: 0, velocity: 600 },
  ];

  it.each(cases)('$name', ({ from, to, velocity }) => {
    const ours = springTrajectory(from, to, velocity, SHEET_SPRING);
    const reference = reanimatedSpring(from, to, velocity, 1000 / 120);
    for (const sample of reference) {
      expect(Math.abs(valueAt(ours, sample.t) - sample.value)).toBeLessThan(0.5);
    }
    expect(Math.abs(last(ours).t - last(reference).t)).toBeLessThan(1000 / 120 + 0.1);
  });
});

describe('overdrag', () => {
  it('resists like gorhom past the end snap points', () => {
    expect(overdrag(0)).toBe(0);
    expect(overdrag(100)).toBeCloseTo(2.5 * (Math.sqrt(101) - 1));
    expect(overdrag(-100)).toBe(-overdrag(100));
  });
});
