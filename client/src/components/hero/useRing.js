import { useCallback, useEffect, useRef, useState } from 'react';

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function useRing({ count, orbitRef, orbRefs, reduceMotion }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const idxRef = useRef(0);
  const posRef = useRef(0);
  const busyRef = useRef(false);
  const rafRef = useRef(0);

  const place = useCallback(() => {
    const orbit = orbitRef.current;
    if (!orbit || count === 0) return;

    const w = orbit.clientWidth;
    const h = orbit.clientHeight;
    const vw = window.innerWidth;
    const radius = w * (vw <= 1000 ? 0.38 : vw < 1400 ? 0.36 : vw < 1600 ? 0.41 : 0.4);
    const step = 360 / count;

    orbRefs.current.forEach((el, j) => {
      if (!el) return;
      let a = ((j - posRef.current) * -step) % 360;
      if (a > 180) a -= 360;
      if (a < -180) a += 360;
      const r = (a * Math.PI) / 180;
      const z = (Math.cos(r) + 1) / 2;
      const scale = 0.24 + 0.76 * Math.pow(z, 3.2);
      const x = Math.sin(r) * radius;
      const y = (1 - z) * h * 0.22;

      const opacity = Math.min(1, Math.max(0, (z - 0.12) * 3));
      el.style.transform = `translate3d(${x.toFixed(1)}px, calc(-50% + ${y.toFixed(
        1
      )}px), 0) scale(${scale.toFixed(3)})`;
      el.style.zIndex = String(Math.round(z * 100));
      el.style.opacity = String(opacity.toFixed(3));
      el.style.visibility = opacity <= 0.01 ? 'hidden' : 'visible';
    });
  }, [count, orbitRef, orbRefs]);

  const go = useCallback(
    (target, dir = 0) => {
      if (count <= 1 || busyRef.current) return;
      const n = count;
      const next = ((target % n) + n) % n;
      if (next === idxRef.current) return;

      let delta = dir
        ? dir * ((((dir > 0 ? next - idxRef.current : idxRef.current - next) % n) + n) % n)
        : ((next - idxRef.current + n + Math.floor(n / 2)) % n) - Math.floor(n / 2);
      if (!delta) delta = next - idxRef.current;

      const from = posRef.current;
      const to = from + delta;
      idxRef.current = next;
      setActiveIdx(next);

      if (reduceMotion) {
        posRef.current = to;
        place();
        return;
      }

      busyRef.current = true;
      const t0 = performance.now();
      const dur = 1000 + 180 * (Math.abs(delta) - 1);

      const frame = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        posRef.current = from + (to - from) * easeInOutCubic(k);
        place();
        if (k < 1) {
          rafRef.current = requestAnimationFrame(frame);
        } else {
          busyRef.current = false;
        }
      };

      rafRef.current = requestAnimationFrame(frame);
    },
    [count, place, reduceMotion]
  );

  useEffect(() => {
    place();
    const orbit = orbitRef.current;
    if (!orbit) return undefined;
    const ro = new ResizeObserver(place);
    ro.observe(orbit);
    return () => {
      ro.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [place, orbitRef]);

  return { activeIdx, go };
}
