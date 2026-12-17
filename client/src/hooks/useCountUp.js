import { useEffect, useRef, useState } from 'react';

/**
 * Animates a numeric value smoothly from its previous value to a new one
 * (used by KPICard for the premium dashboard feel). Non-finite/string values
 * pass through unanimated — callers like the Manufacturer dashboard section
 * already hand KPICard pre-formatted strings (e.g. "12.500g"), which this
 * must never try to tween.
 */
export function useCountUp(target, duration = 700) {
  const [display, setDisplay] = useState(Number.isFinite(target) ? target : 0);
  const fromRef = useRef(Number.isFinite(target) ? target : 0);
  const rafRef = useRef(null);

  useEffect(() => {
    if (!Number.isFinite(target)) { setDisplay(target); return; }
    const from = fromRef.current;
    const to = target;
    if (from === to) return;
    const start = performance.now();

    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      setDisplay(from + (to - from) * eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = to;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => rafRef.current && cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, duration]);

  return display;
}
