import { useGSAP } from '@gsap/react';
import { gsap } from '@/lib/gsap';

/**
 * Reusable GSAP ScrollTrigger fade-up reveal scoped to a container ref.
 * Animates only transform (y) and opacity under 300ms, and respects
 * prefers-reduced-motion via gsap.matchMedia().
 */
export function useScrollReveal(scopeRef, selector = '[data-reveal]') {
  useGSAP(
    () => {
      const scope = scopeRef.current;
      if (!scope) return undefined;

      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const targets = gsap.utils.toArray(selector, scope);
        if (targets.length === 0) return;

        targets.forEach((el) => {
          gsap.from(el, {
            y: 14,
            opacity: 0,
            duration: 0.28,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: el,
              start: 'top 90%',
              once: true,
            },
          });
        });
      });

      return () => mm.revert();
    },
    { scope: scopeRef }
  );
}
