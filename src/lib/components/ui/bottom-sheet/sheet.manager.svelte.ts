import { clamp } from 'lodash-es';
import { AnimatedTranslate, TranslateDirection } from './animated-translate';
import {
  decayTrajectory,
  EDGE_SPRING,
  overdrag,
  projectedSnapIndex,
  RELEASE_VELOCITY_SCALE,
  rubberband,
  SHEET_SPRING,
  springTrajectory,
  VelocityTracker,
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

export type SheetElements = Record<'root' | 'frame' | 'content' | 'inner', HTMLElement>;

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
const WHEEL_INTENT_RISE_PX = 4;
const WHEEL_MOMENTUM_LOCK_MS = 400;
/** Scrolling can't collapse the sheet below its second-largest snap point. */
const WHEEL_LOWEST_SNAP_FROM_TOP = 1;
const LINE_HEIGHT_PX = 16;
/** Just under the layout's page layer (z-10), so the incoming sheet covers the outgoing one. */
const GHOST_Z_INDEX = '9';

export class SheetManager {
  snapIndex = $state(0);
  viewportHeight = $state(typeof window === 'undefined' ? 0 : window.innerHeight);
  /** The frame also extends under the home indicator, by env(safe-area-inset-bottom). */
  readonly maxSnapPx = $derived(this.#snapPx(this.#lastIndex));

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

  #wheelMode = WheelMode.NONE;
  #wheelSheetDelta = 0;
  #lastWheelDelta = 0;
  #wheelLockedAt = 0;
  #wheelIdleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: () => SheetOptions) {
    this.#options = options;
    this.snapIndex = options().initialSnapIndex;
  }

  get #snapPoints() {
    return this.#options().snapPoints;
  }

  get #lastIndex() {
    return this.#snapPoints.length - 1;
  }

  #snapPx(index: number) {
    return (this.viewportHeight * this.#snapPoints[index].height) / 100;
  }

  /** The sheet's translateY when resting at a snap point. 0 is fully expanded. */
  #snapY(index: number) {
    return this.maxSnapPx - this.#snapPx(index);
  }

  /** translateY that puts the whole sheet below the screen. */
  #hiddenY() {
    return this.#els?.frame.offsetHeight ?? this.maxSnapPx;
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
    const hidden = this.#hiddenY();
    this.#sheet.set(animated ? hidden : target);
    if (animated) this.#sheet.play(springTrajectory(hidden, target, 0, SHEET_SPRING));
  }

  snapTo = (index: number, velocity = 0) => {
    if (index < 0 || index > this.#lastIndex) return;
    this.#sheet.play(
      springTrajectory(this.#sheet.stop(), this.#snapY(index), velocity, SHEET_SPRING),
    );
    if (index !== this.#lastIndex) {
      this.#scroll.play(springTrajectory(this.#scroll.stop(), 0, 0, SHEET_SPRING));
    }
    this.#setSnapIndex(index);
  };

  #setSnapIndex(index: number) {
    if (index === this.snapIndex) return;
    this.snapIndex = index;
    this.#options().onSnapChange?.(index, this.#snapPoints[index]);
  }

  collapse = () => this.snapTo(this.#options().initialSnapIndex);

  onPointerDown(e: PointerEvent, fromHandle: boolean) {
    if (this.#pointerId !== null) return;
    // A tap that stops a fling only stops it, like a native scroll view.
    this.#suppressClick = this.#scroll.isAnimating || this.#sheet.isAnimating;
    const isMouse = e.pointerType === 'mouse';
    if (isMouse && (e.button !== 0 || !fromHandle)) return;
    if (!isMouse && e.clientY > window.innerHeight - HOME_GESTURE_ZONE_PX) return;

    this.measureContent();
    this.#resetWheel();
    this.#pointerId = e.pointerId;
    this.#fromHandle = fromHandle;
    this.#mode = GestureMode.PENDING;
    this.#startPointerY = e.clientY;
    this.#startY = this.#sheet.stop();
    this.#startScroll = this.#catchScroll();
    this.#startSnapIndex = this.snapIndex;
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
    const velocity = this.#tracker.velocity();

    if (this.#mode === GestureMode.SHEET) {
      const snaps = this.#snapPoints.map((_, i) => this.#snapY(i));
      const index = projectedSnapIndex(this.#sheet.value, velocity, snaps);
      this.snapTo(index, velocity * RELEASE_VELOCITY_SCALE);
    } else if (this.#mode === GestureMode.SCROLL) {
      this.#releaseScroll(-velocity);
    } else {
      this.#settle();
    }
    this.#endGesture();
  }

  /** The OS took the touch (home swipe, app switch): put the sheet back where it started. */
  cancelGesture = (e?: PointerEvent) => {
    if (this.#mode === GestureMode.IDLE || (e && e.pointerId !== this.#pointerId)) return;
    if (this.#mode === GestureMode.SCROLL) this.#releaseScroll(0);
    else this.snapTo(this.#startSnapIndex);
    this.#endGesture();
  };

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

    const delta = e.deltaY * [1, LINE_HEIGHT_PX, this.#contentHeight][e.deltaMode];
    if (delta === 0) return;
    if (this.#wheelMode === WheelMode.NONE || this.#isFreshWheelInput(delta, e.timeStamp)) {
      this.#wheelMode = this.#startingWheelMode(delta);
      this.#wheelSheetDelta = 0;
      this.#wheelLockedAt = e.timeStamp;
    }
    this.#lastWheelDelta = delta;

    if (this.#wheelMode === WheelMode.SCROLL) {
      const before = this.#scroll.stop();
      const after = clamp(before + delta, 0, this.#maxScroll(0));
      if (after === 0 && before > 0) this.#wheelLockedAt = e.timeStamp;
      this.#scroll.set(after);
    } else if (this.#wheelMode === WheelMode.SHEET) {
      this.#wheelSheet(delta, e.timeStamp);
    }

    clearTimeout(this.#wheelIdleTimer);
    this.#wheelIdleTimer = setTimeout(() => this.#resetWheel(), WHEEL_IDLE_MS);
  };

  /**
   * Momentum only ever shrinks; a notch, a reversal or a growing delta is the user scrolling.
   * Right after the sheet steps or the list hits its top, a growing delta is still the same swipe.
   */
  #isFreshWheelInput(delta: number, time: number) {
    const last = this.#lastWheelDelta;
    const locked = time - this.#wheelLockedAt < WHEEL_MOMENTUM_LOCK_MS;
    const fresh =
      Math.abs(delta) >= DISCRETE_WHEEL_DELTA_PX ||
      Math.sign(delta) !== Math.sign(last) ||
      (!locked && Math.abs(delta) > Math.abs(last) + WHEEL_INTENT_RISE_PX);
    const pullingPastListTop = this.#scroll.value <= AT_REST_TOLERANCE_PX && delta < 0;
    return (
      fresh &&
      (this.#wheelMode === WheelMode.SPENT ||
        (this.#wheelMode === WheelMode.SCROLL && pullingPastListTop))
    );
  }

  #startingWheelMode(delta: number) {
    const expanded = this.snapIndex === this.#lastIndex;
    const scrollable = this.#maxScroll(0) > 0;
    const scrollsContent = this.#scroll.value > AT_REST_TOLERANCE_PX || delta > 0;
    return expanded && scrollable && scrollsContent ? WheelMode.SCROLL : WheelMode.SHEET;
  }

  #wheelSheet(delta: number, time: number) {
    this.#wheelSheetDelta += delta;
    if (Math.abs(this.#wheelSheetDelta) < WHEEL_STEP_THRESHOLD_PX) return;
    const lowest = Math.min(this.snapIndex, this.#lastIndex - WHEEL_LOWEST_SNAP_FROM_TOP);
    this.snapTo(clamp(this.snapIndex + Math.sign(delta), Math.max(0, lowest), this.#lastIndex));
    this.#wheelMode = WheelMode.SPENT;
    this.#wheelLockedAt = time;
  }

  #resetWheel() {
    clearTimeout(this.#wheelIdleTimer);
    this.#wheelMode = WheelMode.NONE;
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
    exit.play(springTrajectory(y, this.#hiddenY(), 0, SHEET_SPRING), () => ghost.remove());
  }

  /** Stops a fling, but lets a bounce past the edge finish so the list doesn't stay stretched. */
  #catchScroll() {
    const scroll = this.#scroll.value;
    const edge = clamp(scroll, 0, this.#maxScroll());
    if (scroll === edge) this.#scroll.stop();
    return edge;
  }

  #activate(e: PointerEvent) {
    const atTop = this.#startY <= AT_REST_TOLERANCE_PX;
    const fingerUp = e.clientY < this.#startPointerY;
    const scrollFirst =
      !this.#fromHandle && atTop && this.#maxScroll(0) > 0 && (this.#startScroll > 0 || fingerUp);

    this.#mode = scrollFirst ? GestureMode.SCROLL : GestureMode.SHEET;
    this.#startPointerY = e.clientY;
    this.#els?.root.setPointerCapture(e.pointerId);
  }

  #dragSheet(pointerY: number) {
    const rawY = this.#startY + (pointerY - this.#startPointerY);
    const lowest = this.#snapY(0);

    if (rawY < 0 && !this.#fromHandle && this.#maxScroll(0) > 0) {
      this.#sheet.set(0);
      this.#setSnapIndex(this.#lastIndex);
      this.#mode = GestureMode.SCROLL;
      this.#startPointerY -= this.#startY;
      this.#startScroll = Math.max(0, this.#scroll.value);
      this.#dragScroll(pointerY);
      return;
    }

    if (rawY < 0) this.#sheet.set(overdrag(rawY));
    else if (rawY > lowest) this.#sheet.set(lowest + overdrag(rawY - lowest));
    else this.#sheet.set(rawY);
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

    if (raw < 0) this.#scroll.set(rubberband(raw, this.#contentHeight));
    else if (raw > max) this.#scroll.set(max + rubberband(raw - max, this.#contentHeight));
    else this.#scroll.set(raw);
  }

  #releaseScroll(velocity: number) {
    const scroll = this.#scroll.value;
    const max = this.#maxScroll();
    const inBounds = scroll >= 0 && scroll <= max;
    this.#scroll.play(
      inBounds
        ? decayTrajectory(scroll, velocity, 0, max)
        : springTrajectory(scroll, clamp(scroll, 0, max), velocity, EDGE_SPRING),
    );
  }

  /** A tap that caught the sheet mid-flight sends it on to the nearest snap point. */
  #settle() {
    const y = this.#sheet.value;
    if (Math.abs(y - this.#snapY(this.snapIndex)) > AT_REST_TOLERANCE_PX) {
      this.snapTo(
        projectedSnapIndex(
          y,
          0,
          this.#snapPoints.map((_, i) => this.#snapY(i)),
        ),
      );
    }
    const scroll = this.#scroll.value;
    const outOfBounds = scroll < 0 || scroll > this.#maxScroll();
    if (outOfBounds && !this.#scroll.isAnimating) this.#releaseScroll(0);
  }

  #endGesture() {
    if (this.#mode === GestureMode.SHEET || this.#mode === GestureMode.SCROLL) {
      this.#suppressClick = true;
    }
    this.#mode = GestureMode.IDLE;
    this.#pointerId = null;
  }
}
