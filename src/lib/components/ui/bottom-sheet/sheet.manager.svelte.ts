import { clamp } from 'lodash-es';
import { AnimatedTranslate, TranslateDirection } from './animated-translate';
import {
  decayTrajectory,
  EDGE_SPRING,
  projectedSnapIndex,
  overdrag,
  RELEASE_VELOCITY_SCALE,
  rubberband,
  SHEET_SPRING,
  springTrajectory,
  VelocityTracker,
  WHEEL_SPRING,
} from './physics';

export interface SnapPoint {
  /** Percent of the viewport height. */
  height: number;
  id?: string;
}

export interface SheetOptions {
  snapPoints: SnapPoint[];
  initialSnapIndex: number;
  onSnapChange?: (index: number, snapPoint: SnapPoint) => void;
}

export interface SheetElements {
  root: HTMLElement;
  frame: HTMLElement;
  content: HTMLElement;
  inner: HTMLElement;
}

enum GestureMode {
  IDLE,
  PENDING,
  SHEET,
  SCROLL,
}

enum WheelMode {
  NONE,
  SHEET,
  SCROLL,
  /** The gesture already moved the sheet; the rest of it, momentum included, is ignored. */
  SPENT,
}

const TOUCH_SLOP_PX = 8;
const MOUSE_SLOP_PX = 3;
/** Touches starting this close to the bottom edge belong to the OS home gesture. */
const HOME_GESTURE_ZONE_PX = 24;
const AT_REST_TOLERANCE_PX = 0.5;
const DISCRETE_WHEEL_DELTA_PX = 50;
const WHEEL_IDLE_MS = 150;
const WHEEL_STEP_THRESHOLD_PX = 12;
const WHEEL_INTENT_RISE_PX = 1;
const LINE_HEIGHT_PX = 16;
/** Just under the layout's page layer (z-10), so the incoming sheet covers the outgoing one. */
const GHOST_Z_INDEX = '9';

export class SheetManager {
  snapIndex = $state(0);
  viewportHeight = $state(typeof window === 'undefined' ? 0 : window.innerHeight);
  safeAreaBottom = $state(0);

  readonly frameHeight = $derived(this.#maxSnapPx() + this.safeAreaBottom);

  #options: () => SheetOptions;
  #els: SheetElements | null = null;
  #sheet = new AnimatedTranslate();
  #scroll = new AnimatedTranslate(TranslateDirection.UP);
  #contentHeight = 0;
  #innerHeight = 0;

  #mode = GestureMode.IDLE;
  #pointerId: number | null = null;
  #fromHandle = false;
  #startPointerY = 0;
  #startY = 0;
  #startScroll = 0;
  #startSnapIndex = 0;
  #tracker = new VelocityTracker();
  #suppressClick = false;
  #wheelTarget: number | null = null;
  #wheelSheetDelta = 0;
  #lastWheelDelta = 0;
  #wheelMode = WheelMode.NONE;
  #wheelIdleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: () => SheetOptions) {
    this.#options = options;
    this.snapIndex = options().initialSnapIndex;
  }

  get #snapPoints() {
    return this.#options().snapPoints;
  }

  #snapPx(index: number) {
    return (this.viewportHeight * this.#snapPoints[index].height) / 100;
  }

  #maxSnapPx() {
    return this.#snapPx(this.#snapPoints.length - 1);
  }

  /** The sheet's translateY when resting at a snap point. 0 is fully expanded. */
  #snapY(index: number) {
    return this.#maxSnapPx() - this.#snapPx(index);
  }

  #snapYs() {
    return this.#snapPoints.map((_, i) => this.#snapY(i));
  }

  #maxScroll(sheetY = this.#sheet.value) {
    return Math.max(0, this.#innerHeight - (this.#contentHeight - sheetY));
  }

  attach(els: SheetElements) {
    this.#els = els;
    this.#sheet.attach(els.frame);
    this.#scroll.attach(els.inner);
  }

  detach() {
    clearTimeout(this.#wheelIdleTimer);
    this.#sheet.attach(null);
    this.#scroll.attach(null);
    this.#els = null;
  }

  measureViewport() {
    this.viewportHeight = window.innerHeight;
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);pointer-events:none;visibility:hidden';
    document.body.appendChild(probe);
    this.safeAreaBottom = probe.offsetHeight;
    probe.remove();

    if (this.#mode === GestureMode.IDLE) {
      this.#sheet.set(this.#snapY(this.snapIndex));
      this.#scroll.set(clamp(this.#scroll.stop(), 0, this.#maxScroll()));
    }
  }

  measureContent() {
    if (!this.#els) return;
    this.#contentHeight = this.#els.content.clientHeight;
    this.#innerHeight = this.#els.inner.scrollHeight;
  }

  enter(animated: boolean) {
    const target = this.#snapY(this.snapIndex);
    if (!animated) {
      this.#sheet.set(target);
      return;
    }
    this.#sheet.set(this.frameHeight);
    this.#sheet.play(springTrajectory(this.frameHeight, target, 0, SHEET_SPRING));
  }

  snapTo = (index: number, velocity = 0) => {
    if (index < 0 || index >= this.#snapPoints.length) return;
    const from = this.#sheet.stop();
    this.#sheet.play(springTrajectory(from, this.#snapY(index), velocity, SHEET_SPRING));

    if (index !== this.#snapPoints.length - 1) {
      const scroll = this.#scroll.stop();
      this.#scroll.play(springTrajectory(scroll, 0, 0, SHEET_SPRING));
    }

    if (index !== this.snapIndex) {
      this.snapIndex = index;
      this.#options().onSnapChange?.(index, this.#snapPoints[index]);
    }
  };

  collapse = () => this.snapTo(this.#options().initialSnapIndex);

  onPointerDown(e: PointerEvent, fromHandle: boolean) {
    if (this.#pointerId !== null) return;
    // A tap that stops a fling only stops it, like a native scroll view.
    this.#suppressClick = this.#scroll.isAnimating;
    const isMouse = e.pointerType === 'mouse';
    if (isMouse && (e.button !== 0 || !fromHandle)) return;
    if (!isMouse && e.clientY > window.innerHeight - HOME_GESTURE_ZONE_PX) return;

    this.measureContent();

    this.#pointerId = e.pointerId;
    this.#fromHandle = fromHandle;
    this.#mode = GestureMode.PENDING;
    this.#startPointerY = e.clientY;
    this.#startY = this.#sheet.stop();
    this.#startScroll = this.#scroll.stop();
    this.#startSnapIndex = this.snapIndex;
    this.#resetWheel();
    this.#tracker.reset();
    this.#tracker.add(e.timeStamp, e.clientY);
  }

  onPointerMove(e: PointerEvent) {
    if (e.pointerId !== this.#pointerId) return;
    this.#tracker.add(e.timeStamp, e.clientY);

    if (this.#mode === GestureMode.PENDING) {
      const slop = e.pointerType === 'mouse' ? MOUSE_SLOP_PX : TOUCH_SLOP_PX;
      if (Math.abs(e.clientY - this.#startPointerY) < slop) return;
      this.#activate(e);
    }

    if (this.#mode === GestureMode.SHEET) this.#dragSheet(e.clientY);
    else if (this.#mode === GestureMode.SCROLL) this.#dragScroll(e.clientY);
  }

  onPointerUp(e: PointerEvent) {
    if (e.pointerId !== this.#pointerId) return;
    this.#tracker.add(e.timeStamp, e.clientY);
    const fingerVelocity = this.#tracker.velocity();

    if (this.#mode === GestureMode.SHEET) {
      const y = this.#sheet.value;
      this.snapTo(
        projectedSnapIndex(y, fingerVelocity, this.#snapYs()),
        fingerVelocity * RELEASE_VELOCITY_SCALE,
      );
    } else if (this.#mode === GestureMode.SCROLL) {
      this.#releaseScroll(-fingerVelocity);
    } else {
      this.#settle();
    }

    this.#endGesture();
  }

  onPointerCancel(e: PointerEvent) {
    if (e.pointerId !== this.#pointerId) return;
    this.cancelGesture();
  }

  /** The OS took the touch (home swipe, app switch): put the sheet back where it started. */
  cancelGesture() {
    if (this.#mode === GestureMode.IDLE) return;
    if (this.#mode === GestureMode.SCROLL) this.#releaseScroll(0);
    else this.snapTo(this.#startSnapIndex);
    this.#endGesture();
  }

  onClickCapture = (e: MouseEvent) => {
    if (!this.#suppressClick) return;
    this.#suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  };

  /**
   * Scrolling either moves the sheet one snap point or scrolls the content. Trackpad momentum
   * never switches between them, so a fling stops at the edge; fresh input from the user does.
   */
  onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || this.#mode !== GestureMode.IDLE) return;
    e.preventDefault();

    const delta = this.#wheelDeltaPx(e);
    const discrete = Math.abs(delta) >= DISCRETE_WHEEL_DELTA_PX;
    if (this.#wheelMode === WheelMode.NONE || this.#canSwitchWheelMode(delta, discrete)) {
      this.#wheelMode = this.#startingWheelMode(delta);
      this.#wheelSheetDelta = 0;
    }
    this.#lastWheelDelta = delta;

    if (this.#wheelMode === WheelMode.SHEET) this.#wheelSheet(delta);
    else if (this.#wheelMode === WheelMode.SCROLL) this.#wheelScroll(delta, discrete);

    clearTimeout(this.#wheelIdleTimer);
    this.#wheelIdleTimer = setTimeout(() => this.#resetWheel(), WHEEL_IDLE_MS);
  };

  /** Momentum only ever shrinks; a notch, a reversal or a growing delta is the user scrolling. */
  #canSwitchWheelMode(delta: number, discrete: boolean) {
    const last = this.#lastWheelDelta;
    const freshInput =
      discrete ||
      Math.sign(delta) !== Math.sign(last) ||
      Math.abs(delta) > Math.abs(last) + WHEEL_INTENT_RISE_PX;
    if (!freshInput) return false;

    const pullingPastListTop = this.#wheelListScroll() <= AT_REST_TOLERANCE_PX && delta < 0;
    return (
      this.#wheelMode === WheelMode.SPENT ||
      (this.#wheelMode === WheelMode.SCROLL && pullingPastListTop)
    );
  }

  #startingWheelMode(delta: number) {
    const expanded = this.snapIndex === this.#snapPoints.length - 1;
    const scrollable = this.#maxScroll(0) > 0;
    const scrollsContent = this.#wheelListScroll() > AT_REST_TOLERANCE_PX || delta > 0;
    return expanded && scrollable && scrollsContent ? WheelMode.SCROLL : WheelMode.SHEET;
  }

  /** Where the list is headed, so a notch that is still animating counts as arrived. */
  #wheelListScroll() {
    return this.#wheelTarget ?? this.#scroll.value;
  }

  #wheelSheet(delta: number) {
    this.#wheelSheetDelta += delta;
    if (Math.abs(this.#wheelSheetDelta) < WHEEL_STEP_THRESHOLD_PX) return;
    this.snapTo(clamp(this.snapIndex + Math.sign(delta), 0, this.#snapPoints.length - 1));
    this.#wheelMode = WheelMode.SPENT;
  }

  #wheelScroll(delta: number, discrete: boolean) {
    const max = this.#maxScroll(0);
    if (!discrete) {
      this.#wheelTarget = null;
      this.#scroll.set(clamp(this.#scroll.stop() + delta, 0, max));
      return;
    }
    const base =
      this.#scroll.isAnimating && this.#wheelTarget !== null
        ? this.#wheelTarget
        : this.#scroll.value;
    this.#wheelTarget = clamp(base + delta, 0, max);
    const velocity = this.#scroll.velocity;
    this.#scroll.play(
      springTrajectory(this.#scroll.stop(), this.#wheelTarget, velocity, WHEEL_SPRING),
    );
  }

  #resetWheel() {
    clearTimeout(this.#wheelIdleTimer);
    this.#wheelMode = WheelMode.NONE;
    this.#wheelTarget = null;
    this.#wheelSheetDelta = 0;
    this.#lastWheelDelta = 0;
  }

  /**
   * Leaves a static copy of the sheet sliding offscreen, so the next page's sheet can come up while
   * this one goes down.
   */
  exitAsGhost() {
    if (!this.#els) return;
    const y = this.#sheet.stop();
    this.#scroll.stop();

    const ghost = this.#els.root.cloneNode(true) as HTMLElement;
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.zIndex = GHOST_Z_INDEX;
    ghost.style.pointerEvents = 'none';
    // Outside the page's DOM, which Svelte removes as soon as the next page renders.
    document.body.append(ghost);

    const exit = new AnimatedTranslate();
    exit.set(y);
    exit.attach(ghost.firstElementChild as HTMLElement);
    exit.play(springTrajectory(y, this.frameHeight, 0, SHEET_SPRING), () => ghost.remove());
  }

  #activate(e: PointerEvent) {
    const atTop = this.#startY <= AT_REST_TOLERANCE_PX;
    const scrollable = this.#maxScroll(0) > 0;
    const fingerUp = e.clientY < this.#startPointerY;
    const scrollFirst =
      !this.#fromHandle && atTop && scrollable && (this.#startScroll > 0 || fingerUp);

    this.#mode = scrollFirst ? GestureMode.SCROLL : GestureMode.SHEET;
    this.#startPointerY = e.clientY;
    this.#els?.root.setPointerCapture(e.pointerId);
  }

  #dragSheet(pointerY: number) {
    const rawY = this.#startY + (pointerY - this.#startPointerY);
    const lowest = this.#snapY(0);

    if (rawY < 0 && !this.#fromHandle && this.#maxScroll(0) > 0) {
      this.#sheet.set(0);
      this.#mode = GestureMode.SCROLL;
      this.#startPointerY -= this.#startY;
      this.#startScroll = Math.max(0, this.#scroll.value);
      this.#dragScroll(pointerY);
      return;
    }

    let y = rawY;
    if (rawY < 0) y = overdrag(rawY);
    else if (rawY > lowest) y = lowest + overdrag(rawY - lowest);
    this.#sheet.set(y);
  }

  #dragScroll(pointerY: number) {
    const raw = this.#startScroll + (this.#startPointerY - pointerY);
    const max = this.#maxScroll(0);

    if (raw < 0 && !this.#fromHandle) {
      this.#scroll.set(0);
      this.#mode = GestureMode.SHEET;
      this.#startPointerY += this.#startScroll;
      this.#startY = this.#sheet.value;
      this.#dragSheet(pointerY);
      return;
    }

    let scroll = raw;
    if (raw < 0) scroll = rubberband(raw, this.#contentHeight);
    else if (raw > max) scroll = max + rubberband(raw - max, this.#contentHeight);
    this.#scroll.set(scroll);
  }

  #releaseScroll(velocity: number) {
    const scroll = this.#scroll.value;
    const max = this.#maxScroll();
    if (scroll < 0 || scroll > max) {
      this.#scroll.play(springTrajectory(scroll, clamp(scroll, 0, max), velocity, EDGE_SPRING));
    } else {
      this.#scroll.play(decayTrajectory(scroll, velocity, 0, max));
    }
  }

  /** A tap that caught the sheet mid-flight sends it on to the nearest snap point. */
  #settle() {
    const y = this.#sheet.value;
    if (Math.abs(y - this.#snapY(this.snapIndex)) > AT_REST_TOLERANCE_PX) {
      this.snapTo(projectedSnapIndex(y, 0, this.#snapYs()));
    }
    const scroll = this.#scroll.value;
    const max = this.#maxScroll();
    if (scroll < 0 || scroll > max) this.#releaseScroll(0);
  }

  #endGesture() {
    if (this.#mode === GestureMode.SHEET || this.#mode === GestureMode.SCROLL) {
      this.#suppressClick = true;
    }
    this.#mode = GestureMode.IDLE;
    this.#pointerId = null;
  }

  #wheelDeltaPx(e: WheelEvent) {
    if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) return e.deltaY * LINE_HEIGHT_PX;
    if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) return e.deltaY * this.#contentHeight;
    return e.deltaY;
  }
}
