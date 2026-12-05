import { type Trajectory, valueAt, velocityAt } from './physics';

export const translateY = (px: number) => `translate3d(0, ${px}px, 0)`;

/** Which way the element moves as the value grows. */
export enum TranslateDirection {
  DOWN = 1,
  UP = -1,
}

/**
 * Drives an element's vertical translate. Animations are handed to the Web Animations API so the
 * compositor runs them at the display's refresh rate, even while the main thread is busy.
 */
export class AnimatedTranslate {
  #el: HTMLElement | null = null;
  #value = 0;
  #animation: Animation | null = null;
  #trajectory: Trajectory | null = null;
  #direction: TranslateDirection;

  constructor(direction = TranslateDirection.DOWN) {
    this.#direction = direction;
  }

  attach(el: HTMLElement | null) {
    this.stop();
    this.#el = el;
    this.#write(this.#value);
  }

  get isAnimating() {
    return this.#animation !== null;
  }

  get value(): number {
    if (!this.#animation || !this.#trajectory) return this.#value;
    return valueAt(this.#trajectory, this.#elapsed());
  }

  get velocity(): number {
    if (!this.#animation || !this.#trajectory) return 0;
    return velocityAt(this.#trajectory, this.#elapsed());
  }

  set(value: number) {
    this.stop();
    this.#value = value;
    this.#write(value);
  }

  /** Freezes a running animation where it is and returns that position. */
  stop(): number {
    if (this.#animation) {
      const current = this.value;
      this.#value = current;
      this.#write(current);
      this.#animation.cancel();
      this.#animation = null;
      this.#trajectory = null;
    }
    return this.#value;
  }

  play(trajectory: Trajectory, onFinish?: () => void) {
    this.stop();
    const end = trajectory[trajectory.length - 1];
    if (!this.#el || trajectory.length < 2 || end.t <= 0) {
      this.set(end.value);
      onFinish?.();
      return;
    }

    const keyframes = trajectory.map((sample) => ({
      transform: translateY(sample.value * this.#direction),
      offset: sample.t / end.t,
    }));
    const animation = this.#el.animate(keyframes, {
      duration: end.t,
      easing: 'linear',
      fill: 'forwards',
    });
    // Without this the compositor starts the clock a frame or two late, and every restart stalls.
    animation.startTime = document.timeline.currentTime;

    this.#animation = animation;
    this.#trajectory = trajectory;
    this.#value = end.value;

    animation.onfinish = () => {
      if (this.#animation !== animation) return;
      this.#write(end.value);
      animation.cancel();
      this.#animation = null;
      this.#trajectory = null;
      onFinish?.();
    };
  }

  #elapsed(): number {
    return Number(this.#animation?.currentTime ?? 0);
  }

  #write(value: number) {
    if (this.#el) this.#el.style.transform = translateY(value * this.#direction);
  }
}
