import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';
import { ArrowDown, ArrowRight, Bell, ChevronLeft, ChevronRight, Search, ShieldCheck, Timer, Zap } from 'lucide-react';
import { useHeroSim } from './useHeroSim';
import { useRing } from './useRing';
import { useAuthStore } from '@/store/authStore';
import { CommandPalette } from '@/components/CommandPalette';
import { NotificationsDropdown } from '@/components/NotificationsDropdown';
import { GlassShatter } from '@/components/ui/GlassShatter';
import BlurText from '@/components/BlurText';
import './hero.css';

function formatCountdown(totalSec) {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function timeAgo(ts) {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  return sec < 2 ? 'just now' : `${sec}s ago`;
}

export function Hero({ lots, socket }) {
  const user = useAuthStore((s) => s.user);
  const [reduceMotion, setReduceMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [paused, setPaused] = useState(false);
  const [imgErrors, setImgErrors] = useState({});
  const [barKey, setBarKey] = useState(0);
  const [shatterKey, setShatterKey] = useState(0);
  const [cmdOpen, setCmdOpen] = useState(false);

  const magX = useMotionValue(0);
  const magY = useMotionValue(0);
  const springX = useSpring(magX, { stiffness: 300, damping: 20 });
  const springY = useSpring(magY, { stiffness: 300, damping: 20 });

  const handleMagneticMove = (e) => {
    if (reduceMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    magX.set((e.clientX - (rect.left + rect.width / 2)) * 0.18);
    magY.set((e.clientY - (rect.top + rect.height / 2)) * 0.18);
  };

  const handleMagneticLeave = () => {
    magX.set(0);
    magY.set(0);
  };

  const orbitRef = useRef(null);
  const orbRefs = useRef([]);
  const swipeStartXRef = useRef(null);

  const lotCount = lots && lots.length > 0 ? lots.length : 5;
  const { activeIdx, go } = useRing({
    count: lotCount,
    orbitRef,
    orbRefs,
    reduceMotion,
  });

  const { lotStates, activeLot, flashTick, announcedPrice, placeQuickBid } = useHeroSim({
    lots,
    socket,
    activeIdx,
  });

  // Preload only adjacent orb images to keep initial LCP fast
  useEffect(() => {
    if (lotStates.length <= 1) return;
    const prevIdx = (activeIdx - 1 + lotStates.length) % lotStates.length;
    const nextIdx = (activeIdx + 1) % lotStates.length;
    [prevIdx, nextIdx].forEach((idx) => {
      const src = lotStates[idx]?.img;
      if (src) {
        const im = new Image();
        im.decoding = 'async';
        im.src = src;
      }
    });
  }, [activeIdx, lotStates]);

  // Listen to prefers-reduced-motion changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReduceMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Auto-advance every 6s unless paused or tab hidden
  useEffect(() => {
    if (paused || reduceMotion) return undefined;

    let timer = null;
    const schedule = () => {
      timer = setTimeout(() => {
        if (!document.hidden) {
          go(activeIdx + 1, 1);
          setBarKey((k) => k + 1);
        }
      }, 6000);
    };

    schedule();
    const onVis = () => {
      if (document.hidden && timer) {
        clearTimeout(timer);
      } else if (!document.hidden) {
        setBarKey((k) => k + 1);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [activeIdx, paused, reduceMotion, go]);

  // Keyboard arrow keys
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        go(activeIdx + 1, 1);
        setBarKey((k) => k + 1);
      } else if (e.key === 'ArrowLeft') {
        go(activeIdx - 1, -1);
        setBarKey((k) => k + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIdx, go]);

  if (!activeLot) return null;

  const isUrgent = activeLot.endsInSec < 60;
  const isEndingSoon = activeLot.endsInSec < 300;
  const pad = (n) => String(n).padStart(2, '0');

  const handleNavLot = (target, dir) => {
    go(target, dir);
    setBarKey((k) => k + 1);
    setShatterKey((k) => k + 1);
  };

  const handleQuickBid = (mult) => {
    placeQuickBid(mult);
    setShatterKey((k) => k + 1);
  };

  const handleStagePointerDown = (e) => {
    swipeStartXRef.current = e.clientX;
  };

  const handleStagePointerUp = (e) => {
    if (swipeStartXRef.current === null) return;
    const dx = e.clientX - swipeStartXRef.current;
    swipeStartXRef.current = null;
    if (Math.abs(dx) < 40) return;
    handleNavLot(dx < 0 ? activeIdx + 1 : activeIdx - 1, dx < 0 ? 1 : -1);
  };

  return (
    <section
      className="bf-stage"
      style={{
        '--bg-a': activeLot.bg[0],
        '--bg-b': activeLot.bg[1],
        '--ink': activeLot.ink,
      }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => {
        setPaused(false);
        setBarKey((k) => k + 1);
      }}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setPaused(false);
        }
      }}
    >
      <div className="bf-grain" />

      {/* Navbar */}
      <header className="bf-nav">
        <Link to="/" className="bf-logo" aria-label="BidFlow home">
          <i>B</i>BIDFLOW
        </Link>

        <nav className="bf-pill-nav" aria-label="Primary">
          <a href="#live-auctions" aria-current="page">
            Live
          </a>
          <a href="#ending-soon">Ending soon</a>
          <Link to="/auctions/new">Sell item</Link>
          <Link to="/watchlist">Watchlist</Link>
        </nav>

        <div className="justify-self-end flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="bf-icon-btn"
            aria-label="Search auctions (Ctrl+K)"
          >
            <Search className="w-4 h-4" />
          </button>
          {user ? (
            <NotificationsDropdown triggerClassName="bf-icon-btn relative" />
          ) : (
            <Link to="/login" className="bf-icon-btn relative" aria-label="Sign in for notifications">
              <Bell className="w-4 h-4" />
            </Link>
          )}
          <Link
            to={user ? '/dashboard' : '/login'}
            className="px-4 py-2 rounded-full border border-current/30 text-xs font-semibold tracking-wide hover:bg-current/15 transition"
          >
            {user ? user.name.split(' ')[0] : 'Sign in'}
          </Link>
        </div>
      </header>

      {/* Main 3-column stage */}
      <main className="bf-main">
        {/* Left Story */}
        <div className="bf-left">
          <div className="bf-story-block">
            <span className="inline-flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.2em] opacity-85">
              <span className="bf-live-dot" aria-hidden="true" />
              Live auctions · Ending today
            </span>

            <BlurText
              as="h1"
              text="Bid live. Win in real time."
              delay={35}
              stepDuration={0.24}
              blur={0}
              distance={10}
              easing={[0.22, 1, 0.36, 1]}
              animateBy="words"
              direction="bottom"
              trigger="load"
              className="bf-h1 !m-0"
            />

            <p className="mt-4 text-sm leading-relaxed opacity-85 max-w-sm">
              Instant socket-powered bids, fair 60-second anti-sniping extensions, and verified
              seller checkout built for high-demand drops.
            </p>

            <ul className="flex flex-wrap gap-2 mt-5 text-xs font-medium" aria-label="Platform highlights">
              <li className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-current/25 bg-current/10">
                <Zap className="w-3.5 h-3.5" />
                Instant bids
              </li>
              <li className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-current/25 bg-current/10">
                <Timer className="w-3.5 h-3.5" />
                Anti-sniping
              </li>
              <li className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-current/25 bg-current/10">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified sellers
              </li>
            </ul>
          </div>

          <motion.div
            className="bf-cta-wrap"
            style={reduceMotion ? undefined : { x: springX, y: springY }}
            onMouseMove={handleMagneticMove}
            onMouseLeave={handleMagneticLeave}
          >
            {activeLot.isLiveBackend ? (
              <Link to={`/auctions/${activeLot.id}`} className="bf-cta">
                Inspect &amp; bid live
                <span>
                  <ArrowRight className="w-4 h-4" />
                </span>
              </Link>
            ) : (
              <a href="#live-auctions" className="bf-cta">
                Browse live auctions
                <span>
                  <ArrowRight className="w-4 h-4" />
                </span>
              </a>
            )}
          </motion.div>
        </div>

        {/* Center Orbit Ring */}
        <div
          className="bf-product relative touch-pan-y"
          onPointerDown={handleStagePointerDown}
          onPointerUp={handleStagePointerUp}
        >
          <GlassShatter triggerKey={shatterKey} reduceMotion={reduceMotion} />
          <div className="bf-orbit" ref={orbitRef}>
            {lotStates.map((lot, j) => (
              <div
                key={lot.id}
                className="bf-orb"
                ref={(el) => {
                  orbRefs.current[j] = el;
                }}
                aria-hidden={j !== activeIdx ? 'true' : undefined}
              >
                <div className="bf-orb-in">
                  {imgErrors[lot.id] ? (
                    <div
                      className="bf-orb-placeholder"
                      style={{ backgroundColor: lot.accent, color: lot.ink }}
                    >
                      <span>{lot.name}</span>
                    </div>
                  ) : (
                    <img
                      className="bf-orb-img"
                      src={lot.img}
                      alt={lot.name}
                      draggable="false"
                      decoding="async"
                      fetchPriority={j === activeIdx ? 'high' : 'auto'}
                      onError={() => setImgErrors((prev) => ({ ...prev, [lot.id]: true }))}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          <AnimatePresence mode="popLayout">
            {activeLot.lastBidChip && (
              <motion.div
                key={activeLot.lastBidChip.key}
                className="bf-bid-chip"
                initial={reduceMotion ? false : { opacity: 0, y: 14, scale: 0.82 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              >
                +${activeLot.lastBidChip.delta} · {activeLot.lastBidChip.bidder}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="bf-shadow" />
        </div>

        {/* Right Bid Panel */}
        <aside className="bf-right" aria-label="Live bidding controls">
          <div className="bf-price-block">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] opacity-75 block">
                Current bid
              </span>
              <span
                key={flashTick}
                className={`bf-price inline-block ${
                  flashTick > 0 && !reduceMotion ? 'bf-price-flash' : ''
                }`}
              >
                ${activeLot.currentBid.toLocaleString()}
              </span>
              <span className="sr-only" aria-live="polite">
                {announcedPrice}
              </span>
            </div>

            <div className="text-xs opacity-80 space-y-0.5">
              <p>Starting at ${activeLot.startBid.toLocaleString()}</p>
              <p>
                {activeLot.bidCount} bids · {activeLot.watchers} watching
              </p>
            </div>
          </div>

          <div className="bf-countdown-block flex flex-col items-end gap-1 mt-2">
            <div className="flex items-center gap-2">
              {isEndingSoon && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold uppercase tracking-wider">
                  Ending soon
                </span>
              )}
              <span
                aria-live="polite"
                className={`bf-font-display text-lg font-bold tabular-nums ${
                  isUrgent ? 'text-rose-500' : ''
                }`}
              >
                {formatCountdown(activeLot.endsInSec)}
              </span>
            </div>

            {activeLot.userStatus === 'winning' && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[11px] font-semibold">
                You&apos;re winning
              </span>
            )}
            {activeLot.userStatus === 'outbid' && (
              <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-semibold">
                You&apos;ve been outbid
              </span>
            )}
          </div>

          <div className="bf-quickbid-block flex flex-col items-end gap-2 mt-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] opacity-75">
              Quick bid
            </span>
            <div className="flex gap-2">
              {[1, 2, 5].map((mult) => (
                <button
                  key={mult}
                  type="button"
                  onClick={() => handleQuickBid(mult)}
                  aria-label={`Quick bid plus $${activeLot.increment * mult}`}
                  className="px-3 py-1.5 rounded-full border border-current/35 text-xs font-semibold hover:bg-current/15 active:scale-95 transition"
                >
                  +${activeLot.increment * mult}
                </button>
              ))}
            </div>
          </div>

          <div className="bf-thumbs-block flex flex-col items-end gap-2 mt-4">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] opacity-75">
              Lot · <strong className="opacity-100">{activeLot.name}</strong>
            </span>
            <div className="flex gap-2.5" role="radiogroup" aria-label="Featured lots">
              {lotStates.map((lot, j) => (
                <button
                  key={lot.id}
                  type="button"
                  role="radio"
                  aria-checked={j === activeIdx}
                  aria-label={lot.name}
                  onClick={() => handleNavLot(j)}
                  className="bf-thumb"
                  style={{ backgroundColor: lot.accent }}
                >
                  {!imgErrors[lot.id] && (
                    <img src={lot.img} alt="" className="w-full h-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </main>

      {/* Bottom Bar */}
      <footer className="bf-bottom">
        <div className="bf-arrows flex gap-3">
          <button
            type="button"
            onClick={() => handleNavLot(activeIdx - 1, -1)}
            aria-label="Previous lot"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => handleNavLot(activeIdx + 1, 1)}
            aria-label="Next lot"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="bf-ticker text-center text-xs space-y-1 min-h-[48px] flex flex-col justify-end">
          {activeLot.recentBids.length === 0 ? (
            <p className="opacity-85">Waiting for the next live bid…</p>
          ) : (
            <AnimatePresence initial={false}>
              {activeLot.recentBids.slice(0, 3).map((b) => (
                <motion.p
                  key={b.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 0.9, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                >
                  <strong>{b.bidder}</strong> bid ${b.amount.toLocaleString()} · {timeAgo(b.ts)}
                </motion.p>
              ))}
            </AnimatePresence>
          )}
          <a
            href="#ending-soon"
            className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-[0.16em] opacity-75 hover:opacity-100 transition-opacity pt-0.5"
          >
            Explore live lots <ArrowDown className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>

        <div className="justify-self-end flex flex-col items-end gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] opacity-80">
            {activeLot.name}
          </span>
          <div className="flex items-center gap-3 tabular-nums">
            <b className="bf-font-display text-3xl sm:text-4xl font-semibold leading-none">
              {pad(activeIdx + 1)}
            </b>
            <span className="bf-timebar" aria-hidden="true">
              <i key={barKey} className={!paused && !reduceMotion ? 'run' : ''} />
            </span>
            <span className="text-xs font-semibold opacity-65">{pad(lotCount)}</span>
          </div>
        </div>
      </footer>
      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
    </section>
  );
}
