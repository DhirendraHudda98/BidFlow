import { AnimatePresence, motion } from 'motion/react';

const SHARDS = [
  { id: 0, clip: 'polygon(0% 0%, 45% 12%, 22% 48%)', dx: -95, dy: -85, rot: -38 },
  { id: 1, clip: 'polygon(45% 12%, 82% 0%, 60% 42%)', dx: 45, dy: -105, rot: 26 },
  { id: 2, clip: 'polygon(82% 0%, 100% 38%, 60% 42%)', dx: 110, dy: -60, rot: 44 },
  { id: 3, clip: 'polygon(0% 0%, 22% 48%, 0% 62%)', dx: -115, dy: -15, rot: -52 },
  { id: 4, clip: 'polygon(22% 48%, 60% 42%, 44% 72%)', dx: -18, dy: -35, rot: 19 },
  { id: 5, clip: 'polygon(60% 42%, 100% 38%, 84% 76%)', dx: 105, dy: 25, rot: 34 },
  { id: 6, clip: 'polygon(0% 62%, 22% 48%, 30% 100%)', dx: -95, dy: 80, rot: -41 },
  { id: 7, clip: 'polygon(22% 48%, 44% 72%, 30% 100%)', dx: -35, dy: 100, rot: -22 },
  { id: 8, clip: 'polygon(44% 72%, 84% 76%, 62% 100%)', dx: 35, dy: 108, rot: 28 },
  { id: 9, clip: 'polygon(84% 76%, 100% 38%, 100% 100%)', dx: 112, dy: 90, rot: 48 },
  { id: 10, clip: 'polygon(30% 100%, 44% 72%, 62% 100%)', dx: 8, dy: 120, rot: -15 },
  { id: 11, clip: 'polygon(26% 18%, 55% 24%, 42% 46%)', dx: 12, dy: -75, rot: 31 },
];

export function GlassShatter({ triggerKey = 0, reduceMotion = false, className = '' }) {
  if (reduceMotion || !triggerKey) return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-30 overflow-visible ${className}`}
    >
      <AnimatePresence>
        <motion.div key={triggerKey} className="relative h-full w-full">
          {SHARDS.map((s) => (
            <motion.div
              key={s.id}
              initial={{ opacity: 0.85, x: 0, y: 0, rotate: 0, scale: 1 }}
              animate={{
                opacity: 0,
                x: s.dx,
                y: s.dy,
                rotate: s.rot,
                scale: 0.72,
              }}
              transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}
              style={{ clipPath: s.clip }}
              className="absolute inset-0 bg-gradient-to-br from-white/55 via-white/25 to-sky-100/20 dark:from-white/30 dark:via-white/10 dark:to-sky-300/10 backdrop-blur-sm border border-white/60 shadow-lg"
            />
          ))}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
