import { useEffect } from 'react';
import { ReactLenis, useLenis } from 'lenis/react';
import 'lenis/dist/lenis.css';
import { gsap, ScrollTrigger } from '@/lib/gsap';

function LenisGsapSync() {
  const lenis = useLenis();

  useEffect(() => {
    if (!lenis) return undefined;

    const onScroll = () => ScrollTrigger.update();
    lenis.on('scroll', onScroll);

    const updateRaf = (time) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(updateRaf);
    gsap.ticker.lagSmoothing(0);

    return () => {
      lenis.off('scroll', onScroll);
      gsap.ticker.remove(updateRaf);
    };
  }, [lenis]);

  return null;
}

export function SmoothScrollProvider({ children }) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <ReactLenis
      root
      options={{
        autoRaf: false,
        lerp: prefersReduced ? 1 : 0.12,
        smoothWheel: !prefersReduced,
      }}
    >
      <LenisGsapSync />
      {children}
    </ReactLenis>
  );
}
