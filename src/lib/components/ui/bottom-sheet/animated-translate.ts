import { type Trajectory, valueAt } from './physics';

/** Which way the element moves as the value grows. */
export enum TranslateDirection {
  DOWN = 1,
  UP = -1,
}

/**
 * Drives an element's vertical translate. Animations go through the Web Animations API so the
 * compositor runs them at the display's refresh rate.
 */
export class AnimatedTranslate {
  #el: HTMLElement | null = null;
  #value = 0;
  #animation: Animation | null = null;
  #trajectory: Trajectory = [];

  constructor(private readonly direction = TranslateDirection.DOWN) {}

  attach(el: HTMLElement | null) {
    this.stop();
    this.#el = el;
    this.#write(this.#value);
  }

  get isAnimating() {
    return this.#animation !== null;
  }

  get value(): number {
    if (!this.#animation) return this.#value;
    return valueAt(this.#trajectory, Number(this.#animation.currentTime ?? 0));
  }

  set(value: number) {
    this.stop();
    this.#value = value;
    this.#write(value);
  }

  /** Freezes a running animation where it is and returns that position. */
  stop(): number {
    if (this.#animation) this.#finish(this.value);
    return this.#value;
  }

  play(trajectory: Trajectory, onFinish?: () => void) {
    this.stop();
    const end = trajectory[trajectory.length - 1];
    if (!this.#el || end.t <= 0) {
      this.set(end.value);
      onFinish?.();
      return;
    }

    const keyframes = trajectory.map(({ t, value }) => ({
      transform: this.#transform(value),
      offset: t / end.t,
    }));
    const animation = this.#el.animate(keyframes, { duration: end.t, fill: 'forwards' });
    // Without this the compositor starts the clock a frame or two late, and every restart stalls.
    animation.startTime = document.timeline.currentTime;
    this.#animation = animation;
    this.#trajectory = trajectory;
    animation.onfinish = () => {
      if (this.#animation !== animation) return;
      this.#finish(end.value);
      onFinish?.();
    };
  }

  #finish(value: number) {
    this.#value = value;
    this.#write(value);
    this.#animation?.cancel();
    this.#animation = null;
  }

  #transform(value: number) {
    return `translate3d(0, ${value * this.direction}px, 0)`;
  }

  #write(value: number) {
    if (this.#el) this.#el.style.transform = this.#transform(value);
  }
}
