/* JK Property Services — the one file that owns JS motion (spec §6.2).
   Sections never animate themselves: they carry data- attributes and this file reads them.
     data-reveal="rise|fade|plow|scale|line"  one-shot entrance (CSS in jk-motion.css)
     data-split                               word-by-word heading reveal
     data-stagger[="90"]                      staggers revealing descendants (ms, capped 540)
     data-draw                                icon stroke draw on entry
     data-parallax="0.3"                      translateY on scroll (desktop only)
     data-magnetic                            drifts toward the pointer (desktop only)
     data-jk-section="name"                   section root; runs SECTIONS[name].init/destroy
   Re-initialises on shopify:section:load and tears down on shopify:section:unload.

   Mobile performance (audit PERF-01, 2026-11-15: TBT 750ms, gsap.min.js ~4.9s of CPU, all of
   it its ticker driving Lenis every frame on phones, where GSAP draws nothing):
   - GSAP + ScrollTrigger are only needed for parallax and magnetic, which only run with
     desktopFx; Lenis only smooths the mouse wheel. All three are vendored assets loaded
     here on demand (URLs on this script tag), only on a fine-pointer desktop, after the
     page is idle or on the first interaction. Phones and touch devices never download them.
   - Each section's reveals (word splitting, stagger, observers) start when it comes within
     a screen of the viewport, not all at boot. Ambient pausing is still wired for every
     section at boot, so nothing off-screen runs. */
(function () {
  'use strict';

  /* ---- Global guard: the first lines, verbatim from the spec ---- */
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile       = window.matchMedia('(max-width: 768px)').matches;
  const isLowPower     = (navigator.hardwareConcurrency || 8) <= 4;
  const finePointer    = window.matchMedia('(pointer: fine)').matches;

  const html = document.documentElement;
  const self = document.currentScript;
  const SRC = self ? { gsap: self.dataset.gsap, st: self.dataset.scrolltrigger, lenis: self.dataset.lenis } : {};
  /* Filled in by loadExtras() once the vendored libraries arrive (desktop only). */
  let gsap = null;
  let ScrollTrigger = null;
  let hasGsap = false;

  /* Hidden-before-reveal CSS only applies while html.jk-motion-on is set. The inline head
     script sets it (not under reduced motion) and removes it if we boot too late. */
  const revealsOn = () => html.classList.contains('jk-motion-on');
  const reduced = isMobile || isLowPower;            // keep everything, reduce intensity
  const desktopFx = !prefersReduced && !reduced && finePointer;

  const flags = { prefersReduced, isMobile, isLowPower, finePointer, reduced, desktopFx, gsap: false, lenis: false };
  if (reduced) { html.style.setProperty('--motion-scale', '0.8'); html.classList.add('jk-lite'); }
  if (desktopFx) html.classList.add('jk-fine');

  const STAGGER_CAP = 540;
  const live = {};                                  // name -> count of live instances, for gate.mjs
  const scopes = new WeakMap();                     // section root -> { ctx, cleanups }

  /* ------------------------------------------------------------ Lenis */
  let lenis = null;
  function initLenis() {
    if (prefersReduced || !window.Lenis || lenis) return;
    lenis = new window.Lenis({ lerp: 0.09, smoothWheel: true, anchors: false });
    flags.lenis = true;
    if (hasGsap) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    } else {
      const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
      requestAnimationFrame(raf);
    }
  }

  /* ------------------------------------------------------ anchor easing
     Links to #id on this page (including "/#quote" from the home page) ease there. */
  /* The bar alone: the utility strip collapses as soon as the page scrolls. */
  function headerOffset() {
    const h = document.querySelector('.jk-header');
    return h ? -(h.getBoundingClientRect().height + 16) : -16;
  }
  function onAnchorClick(e) {
    const a = e.target.closest('a[href*="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const url = new URL(a.href, location.href);
    if (url.pathname !== location.pathname || !url.hash || url.hash === '#') return;
    const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (!target) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { offset: headerOffset(), duration: 1.4 });
    else target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    history.pushState(null, '', url.hash);
    // Move focus for keyboard and screen-reader users without a second jump.
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------- reveals */
  const revealIO = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          markIn(en.target);
          revealIO.unobserve(en.target);
        }
      }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' })
    : null;

  const REVEAL_SEL = '[data-reveal], [data-split], [data-draw]';

  /* Mark an element revealed; once its entrance has run (delay + longest reveal duration),
     mark it done so its own hover transitions apply without the stagger delay. */
  /* Under the loader, entrances would play unseen: queue them and release them as the
     loader starts its exit sweep. */
  const loaderUp = () => html.classList.contains('jk-loading') && !html.classList.contains('jk-loader-out');
  const pendingIn = [];
  if ('MutationObserver' in window) {
    new MutationObserver(() => { if (!loaderUp() && pendingIn.length) pendingIn.splice(0).forEach(markIn); })
      .observe(html, { attributes: true, attributeFilter: ['class'] });
  }
  function markIn(el) {
    if (loaderUp()) { pendingIn.push(el); return; }
    el.classList.add('is-in');
    const delay = parseFloat(el.style.getPropertyValue('--reveal-delay')) || 0;
    setTimeout(() => el.classList.add('is-done'), delay + 1100 * (reduced ? 0.8 : 1) + 80);
  }

  function splitWords(el) {
    if (el.dataset.splitDone) return;
    el.dataset.splitOriginal = el.innerHTML;
    let i = 0;
    const walk = (node) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          const parts = child.textContent.split(/(\s+)/);
          if (parts.length === 1 && !parts[0].trim()) continue;
          const frag = document.createDocumentFragment();
          for (const part of parts) {
            if (!part) continue;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); continue; }
            const w = document.createElement('span');
            w.className = 'jk-split__word';
            w.style.setProperty('--wi', String(i++));
            w.textContent = part;
            frag.appendChild(w);
          }
          child.replaceWith(frag);
        } else if (child.nodeType === 1 && !child.matches('svg, br')) {
          walk(child);
        }
      }
    };
    walk(el);
    el.dataset.splitDone = '1';
  }
  function unsplit(el) {
    if (!el.dataset.splitDone) return;
    el.innerHTML = el.dataset.splitOriginal;
    delete el.dataset.splitDone;
    delete el.dataset.splitOriginal;
  }

  function applyStagger(root) {
    root.querySelectorAll('[data-stagger]').forEach((group) => {
      const step = parseInt(group.dataset.stagger, 10) || 90;
      const items = Array.from(group.querySelectorAll(REVEAL_SEL))
        .filter((el) => el.closest('[data-stagger]') === group);
      items.forEach((el, i) => el.style.setProperty('--reveal-delay', Math.min(i * step, STAGGER_CAP) + 'ms'));
    });
  }

  /* A plow target starts at clip-path: inset(0 100% 0 0). Chrome's IntersectionObserver
     honours the target's own clip-path, so a fully clipped element never "intersects".
     Plow targets are therefore watched through their parent (which is not clipped), with
     the same entry margin; when the parent's top edge enters, its plow children reveal. */
  const plowKids = new Map();                       // parent -> Set(plow children)
  const plowIO = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          const kids = plowKids.get(en.target);
          if (kids) kids.forEach(markIn);
          plowKids.delete(en.target);
          plowIO.unobserve(en.target);
        }
      }, { threshold: 0, rootMargin: '0px 0px -12% 0px' })
    : null;
  function observeReveal(el) {
    if (el.matches('[data-reveal="plow"]') && plowIO) {
      const parent = el.parentElement || el;
      if (!plowKids.has(parent)) { plowKids.set(parent, new Set()); plowIO.observe(parent); }
      plowKids.get(parent).add(el);
    } else {
      revealIO.observe(el);
    }
  }

  function initReveals(root) {
    const els = root.matches && root.matches(REVEAL_SEL) ? [root, ...root.querySelectorAll(REVEAL_SEL)] : [...root.querySelectorAll(REVEAL_SEL)];
    if (!revealsOn() || !revealIO) { els.forEach((el) => el.classList.add('is-in')); return; }
    root.querySelectorAll('[data-split]').forEach(splitWords);
    applyStagger(root);
    els.forEach(observeReveal);
  }
  function destroyReveals(root) {
    root.querySelectorAll(REVEAL_SEL).forEach((el) => {
      if (revealIO) revealIO.unobserve(el);
      const parent = el.parentElement;
      if (parent && plowKids.has(parent)) { plowIO.unobserve(parent); plowKids.delete(parent); }
    });
    root.querySelectorAll('[data-split]').forEach(unsplit);
  }

  /* --------------------------------------------- ambient pause off-screen */
  const ambientIO = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        for (const en of entries) en.target.classList.toggle('is-paused', !en.isIntersecting);
      }, { rootMargin: '10% 0px 10% 0px' })
    : null;
  const AMBIENT_SEL = '[data-ambient], .jk-snow, .jk-ambient';
  function initAmbient(root) {
    if (!ambientIO) return;
    const els = root.matches && root.matches(AMBIENT_SEL) ? [root] : [];
    els.push(...root.querySelectorAll(AMBIENT_SEL));
    els.forEach((el) => ambientIO.observe(el));
  }
  function destroyAmbient(root) {
    if (!ambientIO) return;
    root.querySelectorAll(AMBIENT_SEL).forEach((el) => ambientIO.unobserve(el));
  }
  document.addEventListener('visibilitychange', () => html.classList.toggle('is-doc-hidden', document.hidden));

  /* ----------------------------------------------------- scroll progress
     Native scroll drives it; once Lenis arrives (desktop, deferred) Lenis drives it. */
  let progressBar = null;
  function setProgress(p) {
    if (progressBar) progressBar.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`;
  }
  function initProgress() {
    if (prefersReduced) return;
    let bar = document.querySelector('.jk-progress');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'jk-progress';
      bar.setAttribute('aria-hidden', 'true');
      document.body.appendChild(bar);
    }
    progressBar = bar;
    let ticking = false;
    const read = () => {
      if (!lenis) {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setProgress(max > 0 ? window.scrollY / max : 0);
      }
      ticking = false;
    };
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(read); } }, { passive: true });
    read();
  }

  /* ------------------------------------------------------------ cursor ring
     Operator 2026-11-14 (replaces the headlight glow): a small hollow ring that trails
     the native pointer (which stays visible). It eases after the pointer, grows over
     anything clickable, dips on press and fades over text fields so it never sits on the
     caret. White with mix-blend-mode: difference, so one ring reads on navy and on white.
     Any fine pointer with hover, low-power machines included (two transforms a frame,
     and the loop sleeps once the ring has caught up). Never under reduced motion.
     Lives in the top layer's dialog while a modal is open (jk-ui.js moves it). */
  const CLICKABLE = 'a[href], button, [role="button"], label, select, summary, input[type="radio"], input[type="checkbox"], input[type="submit"]';
  const TYPABLE = 'input:not([type="radio"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]), textarea, [contenteditable="true"]';
  function initCursor() {
    if (prefersReduced || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (document.body.dataset.cursorGlow === 'false') return;      // Theme settings > Motion
    const el = document.createElement('div');
    el.className = 'jk-cursor';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="jk-cursor__ring"></span>';
    document.body.appendChild(el);
    html.classList.add('jk-has-cursor');
    let x = -100, y = -100, tx = -100, ty = -100, running = false, seen = false;
    const tick = () => {
      x += (tx - x) * 0.2;
      y += (ty - y) * 0.2;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (Math.abs(tx - x) + Math.abs(ty - y) > 0.1) requestAnimationFrame(tick);
      else running = false;
    };
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      tx = e.clientX; ty = e.clientY;
      if (!seen) { x = tx; y = ty; seen = true; el.classList.add('is-seen'); }
      el.classList.add('is-live');
      const t = e.target instanceof Element ? e.target : null;
      el.classList.toggle('is-hover', !!(t && t.closest(CLICKABLE)));
      el.classList.toggle('is-text', !!(t && t.closest(TYPABLE)));
      if (!running) { running = true; requestAnimationFrame(tick); }
    }, { passive: true });
    window.addEventListener('pointerdown', () => el.classList.add('is-down'), { passive: true });
    window.addEventListener('pointerup', () => el.classList.remove('is-down'), { passive: true });
    // Left the window: a mouseout with nowhere to go, at the window's edge. (pointerleave
    // on <html> also fired on press; a closing modal fires a null mouseout mid-window.)
    document.addEventListener('mouseout', (e) => {
      if (e.relatedTarget) return;
      const edge = e.clientX <= 1 || e.clientY <= 1 || e.clientX >= innerWidth - 1 || e.clientY >= innerHeight - 1;
      if (edge) el.classList.remove('is-live');
    });
  }

  /* -------------------------------------------- magnetic + parallax (desktop) */
  function initMagnetic(root, cleanups) {
    if (!desktopFx || !hasGsap) return;
    root.querySelectorAll('[data-magnetic]').forEach((el) => {
      const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3.out' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3.out' });
      const radius = 40, pull = 0.25;
      const move = (e) => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const near = Math.abs(dx) < r.width / 2 + radius && Math.abs(dy) < r.height / 2 + radius;
        xTo(near ? dx * pull : 0); yTo(near ? dy * pull : 0);
      };
      window.addEventListener('pointermove', move, { passive: true });
      cleanups.push(() => { window.removeEventListener('pointermove', move); gsap.set(el, { x: 0, y: 0 }); });
    });
  }
  function initParallax(root) {
    if (!desktopFx || !hasGsap) return;
    root.querySelectorAll('[data-parallax]').forEach((el) => {
      const f = parseFloat(el.dataset.parallax) || 0.3;
      const trigger = el.closest('[data-jk-section], section') || el;
      gsap.fromTo(el, { yPercent: 0 }, {
        yPercent: f * 30, ease: 'none',
        scrollTrigger: { trigger, start: 'top top', end: 'bottom top', scrub: true },
      });
    });
  }

  /* ------------------------------------------------- section behaviours
     One entry per section type, filled in as each section is built. Each gets the
     section root and a cleanups array; anything created inside a gsap.context is
     reverted automatically on teardown. */
  const SECTIONS = {
    /* Client logos: the marquee's speed eases in from a crawl when it enters the view. */
    'logo-marquee': {
      init(root) {
        if (prefersReduced || !('IntersectionObserver' in window)) return;
        const track = root.querySelector('[data-logo-track]');
        if (!track || !track.getAnimations) return;
        let raf = 0;
        const io = new IntersectionObserver(([en]) => {
          if (!en.isIntersecting) return;
          io.disconnect();
          const anim = track.getAnimations()[0];
          if (!anim) return;
          const t0 = performance.now(), dur = 1600;
          const step = (t) => {
            const p = Math.min(1, (t - t0) / dur);
            anim.playbackRate = 0.15 + 0.85 * (1 - Math.pow(1 - p, 3));
            if (p < 1) raf = requestAnimationFrame(step);
          };
          anim.playbackRate = 0.15;
          raf = requestAnimationFrame(step);
        });
        io.observe(root);
        return () => { io.disconnect(); cancelAnimationFrame(raf); };
      },
    },
  };

  /* --------------------------------------------------- scope lifecycle */
  function initScope(root) {
    if (!root || scopes.has(root)) return;
    const s = { ctx: null, cleanups: [] };
    scopes.set(root, s);
    initReveals(root);
    initAmbient(root);
    root.querySelectorAll('[data-jk-section]').forEach((el) => startSection(el, s.cleanups));
    if (root.matches && root.matches('[data-jk-section]')) startSection(root, s.cleanups);
    if (hasGsap) initGsapFx(root, s);
  }
  /* Desktop-only GSAP work for one scope, inside a gsap.context so teardown reverts it.
     Runs at scope init when GSAP is already here, or later from loadExtras(). */
  function initGsapFx(root, s) {
    if (!hasGsap || s.ctx || !desktopFx) return;
    s.ctx = gsap.context(() => { initMagnetic(root, s.cleanups); initParallax(root); }, root);
  }

  /* Lazy scopes: a section starts when it comes within one screen of the viewport. Until
     then its reveal targets stay hidden (they are below the fold anyway); its ambient loops
     are already paused by initAmbientAll(). */
  const lazyIO = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          lazyIO.unobserve(en.target);
          initScope(en.target);
        }
      }, { rootMargin: '100% 0px 100% 0px' })
    : null;
  function queueScope(root) {
    if (!lazyIO || !revealsOn()) { initScope(root); return; }
    lazyIO.observe(root);
  }
  function initAmbientAll() {
    if (!ambientIO) return;
    document.querySelectorAll(AMBIENT_SEL).forEach((el) => ambientIO.observe(el));
  }

  /* ------------------------------------------- deferred vendor libraries (desktop)
     Loaded once, in order, after idle or the first interaction. Never on touch / phones,
     never under reduced motion. */
  let extrasState = 'idle';
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (!src) { resolve(); return; }
      const sc = document.createElement('script');
      sc.src = src;
      sc.async = false;
      sc.onload = () => resolve();
      sc.onerror = () => reject(new Error('failed to load ' + src));
      document.head.appendChild(sc);
    });
  }
  function wantsLenis() {
    return !prefersReduced && finePointer && !isMobile && !!SRC.lenis && document.body.dataset.smoothScroll === 'true';
  }
  function loadExtras() {
    if (extrasState !== 'idle') return;
    extrasState = 'loading';
    const needGsap = desktopFx && SRC.gsap && SRC.st;
    const needLenis = wantsLenis();
    if (!needGsap && !needLenis) { extrasState = 'done'; return; }
    const chain = needGsap ? loadScript(SRC.gsap).then(() => loadScript(SRC.st)) : Promise.resolve();
    chain
      .then(() => (needLenis ? loadScript(SRC.lenis) : null))
      .then(() => {
        if (window.gsap && window.ScrollTrigger) {
          gsap = window.gsap;
          ScrollTrigger = window.ScrollTrigger;
          gsap.registerPlugin(ScrollTrigger);
          hasGsap = true;
          flags.gsap = true;
        }
        initLenis();
        if (lenis) {
          lenis.on('scroll', (l) => setProgress(l.progress));
        }
        if (hasGsap) {
          document.querySelectorAll('.shopify-section').forEach((root) => {
            const s = scopes.get(root);
            if (s) initGsapFx(root, s);
          });
          ScrollTrigger.refresh();
          if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());
        }
        extrasState = 'done';
      })
      .catch((err) => { extrasState = 'done'; console.warn('[jk-motion]', err.message); });
  }
  function scheduleExtras() {
    if (prefersReduced || !finePointer || isMobile) return;          // phones / touch: never
    const go = () => {
      ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach((t) => window.removeEventListener(t, go, opts));
      loadExtras();
    };
    const opts = { passive: true, once: true };
    ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach((t) => window.addEventListener(t, go, opts));
    const idle = () => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 1500));
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
  }
  function startSection(el, cleanups) {
    const name = el.dataset.jkSection;
    const def = SECTIONS[name];
    live[name] = (live[name] || 0) + 1;
    if (!def || !def.init) return;
    try {
      const off = def.init(el, flags);
      if (typeof off === 'function') cleanups.push(off);
    } catch (err) {
      console.error('[jk-motion] ' + name, err);
      el.querySelectorAll(REVEAL_SEL).forEach((n) => n.classList.add('is-in'));
    }
    cleanups.push(() => { live[name] = Math.max(0, (live[name] || 1) - 1); });
  }
  function destroyScope(root) {
    const s = scopes.get(root);
    if (!s) return;
    s.cleanups.forEach((fn) => { try { fn(); } catch (e) { /* teardown must not throw */ } });
    if (s.ctx) s.ctx.revert();
    destroyReveals(root);
    destroyAmbient(root);
    scopes.delete(root);
  }

  /* ------------------------------------------------------ frost sheet fit
     window.jkFitFrost (inline in theme.liquid, run before first paint) trims the hero
     frost sheet to the longest painted line. Re-fit on resize and editor reloads. */
  const fitFrostSheets = (root) => { if (window.jkFitFrost) window.jkFitFrost(root); };
  let fitT = 0;
  window.addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => fitFrostSheets(), 150); }, { passive: true });
  document.addEventListener('shopify:section:load', (e) => fitFrostSheets(e.target));

  /* ---------------------------------------------------------------- boot */
  function boot() {
    document.addEventListener('click', onAnchorClick);
    initAmbientAll();
    // Each Shopify section wrapper is its own scope so the editor can reload it alone.
    // The header group and the first section start now; the rest as they approach.
    const wrappers = Array.from(document.querySelectorAll('.shopify-section'));
    if (wrappers.length) {
      const vh = window.innerHeight;
      wrappers.forEach((w) => {
        const r = w.getBoundingClientRect();
        if (r.top < vh * 1.5) initScope(w);
        else queueScope(w);
      });
    } else {
      initScope(document.body);
    }
    initProgress();
    initCursor();
    scheduleExtras();
    api.booted = true;
    html.classList.add('jk-motion-booted');
  }

  /* Theme editor: re-init on load, tear down on unload. */
  document.addEventListener('shopify:section:load', (e) => {
    initScope(e.target);
    if (hasGsap) ScrollTrigger.refresh();
  });
  document.addEventListener('shopify:section:unload', (e) => { if (lazyIO) lazyIO.unobserve(e.target); destroyScope(e.target); });
  // In the editor, show a selected block's section fully revealed so it can be edited.
  document.addEventListener('shopify:section:select', (e) => {
    e.target.querySelectorAll(REVEAL_SEL).forEach((el) => el.classList.add('is-in'));
  });

  /* If the visitor switches reduced motion on mid-visit, settle everything at once. */
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', (e) => {
    if (!e.matches) return;
    html.classList.remove('jk-motion-on');
    document.querySelectorAll(REVEAL_SEL).forEach((el) => el.classList.add('is-in'));
    if (lenis) { lenis.destroy(); lenis = null; flags.lenis = false; }
  });

  const api = window.JKMotion = {
    booted: false,
    flags,
    live,
    get lenis() { return lenis; },
    define(name, def) { SECTIONS[name] = def; },
    initScope,
    destroyScope,
    refresh() { if (hasGsap) ScrollTrigger.refresh(); },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
