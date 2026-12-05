export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
  overshootClamping: boolean;
  restDisplacementThreshold: number;
  restSpeedThreshold: number;
}

export interface Sample {
  /** Milliseconds since the start of the trajectory. */
  t: number;
  value: number;
}

export type Trajectory = Sample[];

const criticallyDamped = (responseS: number): SpringConfig => {
  const stiffness = (2 * Math.PI) ** 2 / responseS ** 2;
  return {
    stiffness,
    damping: 2 * Math.sqrt(stiffness),
    mass: 1,
    overshootClamping: true,
    restDisplacementThreshold: 0.2,
    restSpeedThreshold: 2,
  };
};

/** @gorhom/bottom-sheet's iOS animation config, which the app used before the web rewrite. */
export const SHEET_SPRING: SpringConfig = {
  damping: 500,
  stiffness: 1000,
  mass: 3,
  overshootClamping: true,
  restDisplacementThreshold: 10,
  restSpeedThreshold: 10,
};
export const EDGE_SPRING = criticallyDamped(0.36);
export const WHEEL_SPRING = criticallyDamped(0.22);

/** gorhom hands half the finger's release velocity to the snap spring. */
export const RELEASE_VELOCITY_SCALE = 0.5;

export const SAMPLE_INTERVAL_MS = 1000 / 120;
const MAX_DURATION_MS = 4000;

/** UIScrollView's normal deceleration rate, per millisecond. */
const DECELERATION_RATE = 0.998;
const DECAY_K_PER_S = -Math.log(DECELERATION_RATE) * 1000;
const DECAY_MIN_VELOCITY_PX_S = 8;

const RUBBERBAND_COEFFICIENT = 0.55;
const OVERDRAG_RESISTANCE = 2.5;

/** Seconds of release velocity used to pick the snap point the sheet heads for. */
const SNAP_PROJECTION_S = 0.2;

/**
 * Same math and stopping rules as Reanimated 3's `withSpring`, including its habit of treating any
 * damping ratio of 1 or more as critically damped.
 */
export function springTrajectory(
  from: number,
  to: number,
  velocity: number,
  config: SpringConfig,
): Trajectory {
  const zeta = config.damping / (2 * Math.sqrt(config.stiffness * config.mass));
  const omega0 = Math.sqrt(config.stiffness / config.mass);
  const omega1 = omega0 * Math.sqrt(Math.max(0, 1 - zeta ** 2));
  const x0 = to - from;
  const v0 = -velocity;

  const stateAt = (s: number) => {
    if (zeta >= 1) {
      const envelope = Math.exp(-omega0 * s);
      return {
        value: to - envelope * (x0 + (v0 + omega0 * x0) * s),
        velocity: envelope * (v0 * (s * omega0 - 1) + s * x0 * omega0 * omega0),
      };
    }
    const envelope = Math.exp(-zeta * omega0 * s);
    const sin = Math.sin(omega1 * s);
    const cos = Math.cos(omega1 * s);
    const offset = envelope * (sin * ((v0 + zeta * omega0 * x0) / omega1) + x0 * cos);
    return {
      value: to - offset,
      velocity:
        zeta * omega0 * offset - envelope * (cos * (v0 + zeta * omega0 * x0) - omega1 * x0 * sin),
    };
  };

  const samples: Trajectory = [{ t: 0, value: from }];
  for (let t = SAMPLE_INTERVAL_MS; t <= MAX_DURATION_MS; t += SAMPLE_INTERVAL_MS) {
    const state = stateAt(t / 1000);
    const overshot =
      config.overshootClamping &&
      ((state.value > to && from < to) || (state.value < to && from > to));
    const atRest =
      Math.abs(state.velocity) < config.restSpeedThreshold &&
      Math.abs(to - state.value) < config.restDisplacementThreshold;

    if (overshot || atRest) {
      samples.push({ t, value: to });
      return samples;
    }
    samples.push({ t, value: state.value });
  }

  samples.push({ t: MAX_DURATION_MS, value: to });
  return samples;
}

/** gorhom's over-drag: square-root resistance, much stiffer than a scroll view's rubber band. */
export function overdrag(overshoot: number): number {
  return Math.sign(overshoot) * (Math.sqrt(1 + Math.abs(overshoot)) - 1) * OVERDRAG_RESISTANCE;
}

/** Momentum scrolling that eases out, then springs back if it runs past an edge. */
export function decayTrajectory(
  from: number,
  velocity: number,
  min: number,
  max: number,
): Trajectory {
  const samples: Trajectory = [{ t: 0, value: from }];
  const positionAt = (s: number) =>
    from + (velocity / DECAY_K_PER_S) * (1 - Math.exp(-DECAY_K_PER_S * s));
  const velocityAt = (s: number) => velocity * Math.exp(-DECAY_K_PER_S * s);

  for (let t = SAMPLE_INTERVAL_MS; t <= MAX_DURATION_MS; t += SAMPLE_INTERVAL_MS) {
    const s = t / 1000;
    const x = positionAt(s);
    const edge = x < min ? min : x > max ? max : null;

    if (edge !== null) {
      const tail = springTrajectory(x, edge, velocityAt(s), EDGE_SPRING);
      return samples.concat(tail.slice(1).map((sample) => ({ ...sample, t: sample.t + t })));
    }

    samples.push({ t, value: x });
    if (Math.abs(velocityAt(s)) < DECAY_MIN_VELOCITY_PX_S) return samples;
  }

  return samples;
}

export function valueAt(trajectory: Trajectory, t: number): number {
  if (t <= trajectory[0].t) return trajectory[0].value;
  for (let i = 1; i < trajectory.length; i++) {
    const b = trajectory[i];
    if (t <= b.t) {
      const a = trajectory[i - 1];
      return a.value + ((b.value - a.value) * (t - a.t)) / (b.t - a.t);
    }
  }
  return trajectory[trajectory.length - 1].value;
}

/** Slope in px/s at time t. */
export function velocityAt(trajectory: Trajectory, t: number): number {
  const ahead = valueAt(trajectory, t + SAMPLE_INTERVAL_MS);
  const behind = valueAt(trajectory, t);
  return ((ahead - behind) / SAMPLE_INTERVAL_MS) * 1000;
}

/** Resistance past an edge: grows ever slower and never reaches `dimension`. */
export function rubberband(overshoot: number, dimension: number): number {
  if (dimension <= 0) return 0;
  const sign = Math.sign(overshoot);
  const distance = Math.abs(overshoot);
  return sign * (1 - 1 / ((distance * RUBBERBAND_COEFFICIENT) / dimension + 1)) * dimension;
}

export function projectedSnapIndex(
  position: number,
  velocity: number,
  snapPositions: number[],
): number {
  const projected = position + velocity * SNAP_PROJECTION_S;
  let best = 0;
  for (let i = 1; i < snapPositions.length; i++) {
    if (Math.abs(snapPositions[i] - projected) < Math.abs(snapPositions[best] - projected)) {
      best = i;
    }
  }
  return best;
}

const VELOCITY_WINDOW_MS = 100;

export class VelocityTracker {
  #samples: Sample[] = [];

  reset() {
    this.#samples = [];
  }

  add(t: number, value: number) {
    this.#samples.push({ t, value });
    const cutoff = t - VELOCITY_WINDOW_MS;
    while (this.#samples.length > 0 && this.#samples[0].t < cutoff) {
      this.#samples.shift();
    }
  }

  /** px/s over the last window; 0 when the pointer stopped before lifting. */
  velocity(): number {
    if (this.#samples.length < 2) return 0;
    const first = this.#samples[0];
    const latest = this.#samples[this.#samples.length - 1];
    const dt = latest.t - first.t;
    if (dt <= 0) return 0;
    return ((latest.value - first.value) / dt) * 1000;
  }
}
