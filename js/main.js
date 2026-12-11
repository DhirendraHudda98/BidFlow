(() => {
  // every colour: page background (centre, edge), text, and the jacket's shell tones
  const VARIANTS = [
    { name: 'Ember', img: 'img/ember.webp',    bg: ['#f58a25', '#b5420a'], ink: '#fff8f2', shell: ['#ffb067', '#f4741b', '#a8400a'], price: 139, was: 189 },
    { name: 'Graphite', img: 'img/graphite.webp', bg: ['#3b3a3c', '#141315'], ink: '#f4f2ee', shell: ['#6f6d72', '#2f2e33', '#121115'], price: 149, was: 199 },
    { name: 'Glacier', img: 'img/glacier.webp',  bg: ['#d9dee4', '#98a1ab'], ink: '#1d2229', shell: ['#ffffff', '#e6e9ee', '#a9b0ba'], price: 149, was: 199 },
    { name: 'Ruby', img: 'img/ruby.webp',     bg: ['#d82a33', '#7d0b14'], ink: '#fff5f5', shell: ['#ff7b83', '#e0263a', '#8a0a18'], price: 139, was: 189 },
    { name: 'Rosewood', img: 'img/rosewood.webp', bg: ['#c98b8f', '#8b5157'], ink: '#fff7f6', shell: ['#fbeaea', '#ead2d2', '#b98d90'], price: 129, was: 179 },
  ];

  // product photo of the jacket in this colour (square, transparent background)
  const jacket = (v) => `<img class="jacket" src="${v.img}" alt="${v.name} cropped puffer jacket" width="900" height="900" draggable="false" decoding="async">`;

  // load every colour up front so the ring never shows an empty slot
  VARIANTS.forEach((v) => { const im = new Image(); im.src = v.img; });

  const stage = document.getElementById('stage');
  const orbit = document.getElementById('orbit');
  const swatches = document.getElementById('swatches');
  const timebar = document.getElementById('timebar');
  const pad = (n) => String(n).padStart(2, '0');
  document.getElementById('countAll').textContent = pad(VARIANTS.length);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let idx = 0, busy = false, timer = 0, uid = 0;

  VARIANTS.forEach((v, i) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', v.name);
    b.style.setProperty('--sw', v.shell[1]);
    b.addEventListener('click', () => { go(i); restart(); });
    swatches.appendChild(b);
  });

  const paint = (i) => {
    const v = VARIANTS[i];
    stage.style.setProperty('--bg-a', v.bg[0]);
    stage.style.setProperty('--bg-b', v.bg[1]);
    stage.style.setProperty('--ink', v.ink);
    document.getElementById('price').textContent = '$' + v.price;
    document.getElementById('was').textContent = '$' + v.was;
    document.getElementById('save').textContent = 'Save ' + Math.round((1 - v.price / v.was) * 100) + '%';
    document.getElementById('colourName').textContent = v.name;
    [...swatches.children].forEach((d, j) => d.setAttribute('aria-checked', j === i));
    document.getElementById('countName').textContent = v.name;
    document.getElementById('countNow').textContent = pad(i + 1);
  };

  // orbit carousel: all colours stand on one ring that turns around the centre.
  // The front of the ring is the chosen colour; the next colour waits at the back left, the previous at the back right.
  const STEP = 360 / VARIANTS.length;
  const orbs = VARIANTS.map((v, j) => {
    const el = document.createElement('div');
    el.className = 'orb';
    el.innerHTML = `<div class="orb-in">${jacket(v, 'o' + j)}</div>`;
    if (j) el.setAttribute('aria-hidden', 'true');
    orbit.appendChild(el);
    return el;
  });
  let pos = 0;               // ring position in "colours", animated between whole numbers
  const place = () => {
    const w = orbit.clientWidth, h = orbit.clientHeight;
    // a tighter ring on narrow screens and mid-size laptops so the back jackets never touch the text
    const vw = window.innerWidth;
    const radius = w * (vw <= 1000 ? 0.4 : vw < 1400 ? 0.37 : vw < 1600 ? 0.42 : 0.4);
    orbs.forEach((el, j) => {
      let a = ((j - pos) * -STEP) % 360;
      if (a > 180) a -= 360;
      if (a < -180) a += 360;
      const r = (a * Math.PI) / 180;
      const z = (Math.cos(r) + 1) / 2;          // 1 at the front, 0 at the very back
      const scale = 0.24 + 0.76 * Math.pow(z, 3.2);
      const x = Math.sin(r) * radius;
      const y = (1 - z) * h * 0.22;              // smaller jackets sit a little lower, like standing further away
      el.style.transform = `translate(${x.toFixed(1)}px, calc(-50% + ${y.toFixed(1)}px)) scale(${scale.toFixed(3)})`;
      el.style.zIndex = String(Math.round(z * 100));
      // the two at the very back stay hidden; they only appear while the ring turns
      el.style.opacity = String(Math.min(1, Math.max(0, (z - 0.12) * 3)).toFixed(3));
      el.style.filter = `brightness(${(0.78 + 0.22 * z).toFixed(3)}) drop-shadow(0 ${Math.round(10 + 20 * z)}px ${Math.round(14 + 26 * z)}px rgba(0,0,0,${(0.18 + 0.12 * z).toFixed(2)}))`;
    });
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const go = (i, dir) => {
    const n = VARIANTS.length;
    i = ((i % n) + n) % n;
    if (i === idx || busy) return;
    // how far round the ring to turn: arrows always go one way, swatches take the short way
    let delta = dir ? dir * (((dir > 0 ? i - idx : idx - i) % n + n) % n) : ((i - idx + n + Math.floor(n / 2)) % n) - Math.floor(n / 2);
    if (!delta) delta = i - idx;
    const from = pos, to = pos + delta;
    idx = i;
    paint(i);
    if (reduce) { pos = to; place(); return; }
    busy = true;
    const t0 = performance.now(), dur = 1000 + 180 * (Math.abs(delta) - 1);
    const frame = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      pos = from + (to - from) * ease(k);
      place();
      if (k < 1) requestAnimationFrame(frame);
      else busy = false;
    };
    requestAnimationFrame(frame);
  };
  new ResizeObserver(place).observe(orbit);

  // auto-advance every 5 s; the line next to the counter fills up until the next colour
  const stop = () => {
    clearTimeout(timer);
    timebar.classList.remove('run');
  };
  const restart = () => {
    stop();
    if (reduce) return;
    void timebar.offsetWidth; // restart the fill animation
    timebar.classList.add('run');
    timer = setTimeout(() => { go(idx + 1, 1); restart(); }, 5000);
  };
  const user = (fn) => () => { fn(); restart(); };
  document.getElementById('nextBtn').addEventListener('click', user(() => go(idx + 1, 1)));
  document.getElementById('prev').addEventListener('click', user(() => go(idx - 1, -1)));
  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { go(idx + 1, 1); restart(); }
    if (e.key === 'ArrowLeft') { go(idx - 1, -1); restart(); }
  });
  stage.addEventListener('pointerenter', stop);
  stage.addEventListener('pointerleave', restart);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : restart()));

  // sizes
  const sizes = document.getElementById('sizes');
  sizes.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    [...sizes.children].forEach((x) => x.setAttribute('aria-pressed', x === b));
  });

  place();
  paint(0);
  restart();
})();
