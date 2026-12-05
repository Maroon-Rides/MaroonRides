export interface Sample {
  /** Milliseconds since the start of the trajectory. */
  t: number;
  value: number;
}

export type Trajectory = Sample[];

/** A critically damped spring that stops on its target instead of overshooting. */
export interface Spring {
  /** Natural frequency, rad/s. */
  omega: number;
  restPx: number;
  restSpeedPxS: number;
}

/** @gorhom/bottom-sheet's iOS config (damping 500, stiffness 1000, mass 3), as Reanimated runs it. */
export const SHEET_SPRING: Spring = { omega: Math.sqrt(1000 / 3), restPx: 10, restSpeedPxS: 10 };
export const EDGE_SPRING: Spring = { omega: (2 * Math.PI) / 0.36, restPx: 0.2, restSpeedPxS: 2 };

/** gorhom hands half the finger's release velocity to the snap spring. */
export const RELEASE_VELOCITY_SCALE = 0.5;

const SAMPLE_INTERVAL_MS = 1000 / 120;
const MAX_DURATION_MS = 4000;
/** UIScrollView's normal deceleration rate, per millisecond. */
const DECAY_K_PER_S = -Math.log(0.998) * 1000;
const DECAY_MIN_VELOCITY_PX_S = 8;
const RUBBERBAND_COEFFICIENT = 0.55;
const OVERDRAG_RESISTANCE = 2.5;
const SNAP_PROJECTION_S = 0.2;
const VELOCITY_WINDOW_MS = 100;

/** Same math and stopping rules as Reanimated 3's `withSpring` with overshoot clamping. */
export function springTrajectory(from: number, to: number, velocity: number, spring: Spring) {
  const { omega } = spring;
  const x0 = to - from;
  const samples: Trajectory = [{ t: 0, value: from }];
  for (let t = SAMPLE_INTERVAL_MS; t <= MAX_DURATION_MS; t += SAMPLE_INTERVAL_MS) {
    const s = t / 1000;
    const envelope = Math.exp(-omega * s);
    const value = to - envelope * (x0 - (velocity - omega * x0) * s);
    const speed = envelope * (velocity * (1 - s * omega) + s * x0 * omega * omega);
    const overshot = (value - to) * (from - to) < 0;
    const atRest = Math.abs(speed) < spring.restSpeedPxS && Math.abs(to - value) < spring.restPx;
    if (overshot || atRest) return [...samples, { t, value: to }];
    samples.push({ t, value });
  }
  return [...samples, { t: MAX_DURATION_MS, value: to }];
}

/** Momentum scrolling that eases out, then springs back if it runs past an edge. */
export function decayTrajectory(from: number, velocity: number, min: number, max: number) {
  const samples: Trajectory = [{ t: 0, value: from }];
  for (let t = SAMPLE_INTERVAL_MS; t <= MAX_DURATION_MS; t += SAMPLE_INTERVAL_MS) {
    const decay = Math.exp((-DECAY_K_PER_S * t) / 1000);
    const value = from + (velocity / DECAY_K_PER_S) * (1 - decay);
    if (value < min || value > max) {
      const tail = springTrajectory(value, value < min ? min : max, velocity * decay, EDGE_SPRING);
      return samples.concat(tail.slice(1).map((sample) => ({ ...sample, t: sample.t + t })));
    }
    samples.push({ t, value });
    if (Math.abs(velocity * decay) < DECAY_MIN_VELOCITY_PX_S) break;
  }
  return samples;
}

export function valueAt(trajectory: Trajectory, t: number): number {
  const i = trajectory.findIndex((sample) => sample.t >= t);
  if (i <= 0) return i === 0 ? trajectory[0].value : trajectory[trajectory.length - 1].value;
  const [a, b] = [trajectory[i - 1], trajectory[i]];
  return a.value + ((b.value - a.value) * (t - a.t)) / (b.t - a.t);
}

/** gorhom's over-drag: square-root resistance, much stiffer than a scroll view's rubber band. */
export function overdrag(overshoot: number): number {
  return Math.sign(overshoot) * (Math.sqrt(1 + Math.abs(overshoot)) - 1) * OVERDRAG_RESISTANCE;
}

/** Resistance past an edge: grows ever slower and never reaches `dimension`. */
export function rubberband(overshoot: number, dimension: number): number {
  if (dimension <= 0) return 0;
  const stretch = Math.abs(overshoot) * RUBBERBAND_COEFFICIENT;
  return Math.sign(overshoot) * (1 - 1 / (stretch / dimension + 1)) * dimension;
}

export function projectedSnapIndex(position: number, velocity: number, snaps: number[]): number {
  const projected = position + velocity * SNAP_PROJECTION_S;
  const distances = snaps.map((snap) => Math.abs(snap - projected));
  return distances.indexOf(Math.min(...distances));
}

export class VelocityTracker {
  #samples: Sample[] = [];

  reset() {
    this.#samples = [];
  }

  add(t: number, value: number) {
    this.#samples = [...this.#samples.filter((s) => s.t >= t - VELOCITY_WINDOW_MS), { t, value }];
  }

  /** px/s over the last window; 0 when the pointer stopped before lifting. */
  velocity(): number {
    const [first, last] = [this.#samples[0], this.#samples[this.#samples.length - 1]];
    if (!first || last.t <= first.t) return 0;
    return ((last.value - first.value) / (last.t - first.t)) * 1000;
  }
}
