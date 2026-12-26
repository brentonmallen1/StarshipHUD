import type { FxEffect } from '../types';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** Where a frozen animation stops, in seconds: late enough that sweeps and rings are visible. */
const STILL_SECONDS = 3;

/**
 * Draw a canvas on every frame, or once per resize when the player's device
 * asks for reduced motion. `draw` gets the seconds since the start, and
 * whether this is that one still picture.
 * Returns the cleanup function.
 */
export function animateCanvas(canvas: HTMLCanvasElement, draw: (elapsed: number, still: boolean) => void): () => void {
  const reduced = window.matchMedia(REDUCED_MOTION);
  const start = performance.now();
  let frame = 0;
  let resize: ResizeObserver | undefined;

  const stop = () => {
    cancelAnimationFrame(frame);
    resize?.disconnect();
  };
  const run = () => {
    stop();
    if (reduced.matches) {
      resize = new ResizeObserver(() => draw(STILL_SECONDS, true));
      resize.observe(canvas);
      return;
    }
    const tick = (now: number) => {
      draw((now - start) / 1000, false);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  run();
  reduced.addEventListener('change', run);
  return () => {
    stop();
    reduced.removeEventListener('change', run);
  };
}

// More than three flashes a second can trigger seizures (WCAG 2.3.1), so both
// flashing effects stay under that. ScanLineWidget.css uses the same periods.
const STROBE_PERIOD = 0.5;
const FLICKER_PERIOD = 1.2;
const PULSE_PERIOD = 1.5;

/** Opacity of a decorative widget's secondary effect at `elapsed` seconds. */
export function fxOpacity(effect: FxEffect, elapsed: number): number {
  // A frozen effect must not freeze half faded out
  if (window.matchMedia(REDUCED_MOTION).matches) return 1;
  switch (effect) {
    case 'flicker': {
      const p = (elapsed / FLICKER_PERIOD) % 1;
      if (p < 0.15) return 0.4;
      if (p < 0.3) return 0.9;
      if (p < 0.45) return 0.5;
      if (p < 0.6) return 1;
      if (p < 0.75) return 0.6;
      if (p < 0.9) return 0.85;
      return 1;
    }
    case 'pulse':
      return 0.3 + 0.7 * (0.5 + 0.5 * Math.cos((elapsed * 2 * Math.PI) / PULSE_PERIOD));
    case 'strobe':
      return (elapsed / STROBE_PERIOD) % 1 < 0.5 ? 1 : 0;
    default:
      return 1;
  }
}
