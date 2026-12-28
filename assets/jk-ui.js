/* JK Property Services — UI behaviour as web components. No animation lives here:
   components only set state (classes, aria, inert); CSS does the moving.
     <jk-header>      .is-scrolled past 80px, .is-hidden while scrolling down
     <jk-drawer>      mobile menu dialog: focus trap, Esc, scroll lock, returns focus
     <jk-sticky-bar>  phones: shown after the hero, hidden over the quote band and footer
     <jk-quote-modal> the quote form popup (native dialog): opens from any #quote link
   Each cleans up in disconnectedCallback, so theme-editor section reloads are safe. */
(function () {
  'use strict';

  const lenis = () => (window.JKMotion && window.JKMotion.lenis) || null;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  /* One rAF-throttled, passive scroll reader shared by every component. */
  const scrollSubs = new Set();
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY || document.documentElement.scrollTop;
      scrollSubs.forEach((fn) => fn(y));
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  /* The cursor ring (jk-motion.js) is position: fixed in <body>; a modal <dialog> sits in
     the top layer above it, so the ring moves into the open dialog and back on close. */
  const cursorInto = (host) => { const c = document.querySelector('.jk-cursor'); if (c && c.parentNode !== host) host.appendChild(c); };

  /* ----------------------------------------------------------------- header */
  class JKHeader extends HTMLElement {
    connectedCallback() {
      this.lastY = window.scrollY;
      this.update = (y) => {
        const scrolled = y > 80;
        this.classList.toggle('is-scrolled', scrolled);
        const drawerOpen = document.documentElement.classList.contains('jk-drawer-open');
        const focusInside = this.contains(document.activeElement);
        if (!scrolled || drawerOpen || focusInside || y < this.lastY - 4) this.classList.remove('is-hidden');
        else if (y > this.lastY + 4 && y > 240) this.classList.add('is-hidden');
        this.lastY = y;
      };
      this.onFocusIn = () => this.classList.remove('is-hidden');
      this.addEventListener('focusin', this.onFocusIn);
      /* Nav dropdowns: caret toggles; Escape, a click outside or focus leaving closes. */
      this.setSub = (btn, open) => btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      this.closeSubs = (except) => this.querySelectorAll('[data-nav-toggle][aria-expanded="true"]').forEach((b) => { if (b !== except) this.setSub(b, false); });
      this.onSubClick = (e) => {
        const btn = e.target.closest('[data-nav-toggle]');
        if (btn) { this.closeSubs(btn); this.setSub(btn, btn.getAttribute('aria-expanded') !== 'true'); return; }
        if (e.target.closest('.jk-nav__sublink')) this.closeSubs();
      };
      this.onDocClick = (e) => { if (!e.target.closest('.jk-nav__item--has-sub')) this.closeSubs(); };
      this.onSubKey = (e) => {
        if (e.key !== 'Escape') return;
        const open = this.querySelector('[data-nav-toggle][aria-expanded="true"]');
        if (open) { this.setSub(open, false); open.focus(); }
      };
      this.onFocusOut = (e) => {
        const item = e.target.closest('.jk-nav__item--has-sub');
        if (item && !item.contains(e.relatedTarget)) this.closeSubs();
      };
      this.addEventListener('click', this.onSubClick);
      this.addEventListener('keydown', this.onSubKey);
      this.addEventListener('focusout', this.onFocusOut);
      document.addEventListener('click', this.onDocClick);
      scrollSubs.add(this.update);
      this.update(window.scrollY);
    }
    disconnectedCallback() {
      scrollSubs.delete(this.update);
      this.removeEventListener('focusin', this.onFocusIn);
      this.removeEventListener('click', this.onSubClick);
      this.removeEventListener('keydown', this.onSubKey);
      this.removeEventListener('focusout', this.onFocusOut);
      document.removeEventListener('click', this.onDocClick);
    }
  }

  /* ----------------------------------------------------------------- drawer */
  class JKDrawer extends HTMLElement {
    connectedCallback() {
      this.toggles = () => document.querySelectorAll(`[data-drawer-toggle][aria-controls="${this.id}"]`);
      this.onToggle = (e) => {
        const t = e.target.closest(`[data-drawer-toggle][aria-controls="${this.id}"]`);
        if (t) { e.preventDefault(); this.isOpen ? this.close() : this.open(t); }
      };
      this.onClick = (e) => {
        if (e.target.closest('[data-drawer-close], .jk-nav__link, .jk-nav__sublink')) this.close(!e.target.closest('a'));
      };
      this.onKey = (e) => {
        if (!this.isOpen) return;
        if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
        if (e.key !== 'Tab') return;
        const items = Array.from(this.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      };
      this.mq = window.matchMedia('(min-width: 990px)');
      this.onMq = (e) => { if (e.matches && this.isOpen) this.close(false); };
      document.addEventListener('click', this.onToggle);
      this.addEventListener('click', this.onClick);
      document.addEventListener('keydown', this.onKey);
      this.mq.addEventListener('change', this.onMq);
      this.isOpen = false;
    }
    disconnectedCallback() {
      if (this.isOpen) this.close(false);
      document.removeEventListener('click', this.onToggle);
      document.removeEventListener('keydown', this.onKey);
      this.mq.removeEventListener('change', this.onMq);
    }
    setToggles(open) {
      this.toggles().forEach((t) => {
        t.setAttribute('aria-expanded', String(open));
        const lo = t.querySelector('[data-label-open]'), lc = t.querySelector('[data-label-close]');
        if (lo && lc) { lo.hidden = open; lc.hidden = !open; }
      });
    }
    open(opener) {
      this.opener = opener || document.activeElement;
      this.isOpen = true;
      this.removeAttribute('inert');
      this.classList.add('is-open');
      this.setToggles(true);
      document.documentElement.classList.add('jk-drawer-open');
      document.body.classList.add('is-scroll-locked');
      if (lenis()) lenis().stop();
      // Focus the first link once the panel is on its way in.
      requestAnimationFrame(() => {
        const first = this.querySelector('.jk-nav__link') || this.querySelector(FOCUSABLE);
        if (first) first.focus({ preventScroll: true });
      });
    }
    close(returnFocus = true) {
      this.isOpen = false;
      this.classList.remove('is-open');
      this.setAttribute('inert', '');
      this.setToggles(false);
      document.documentElement.classList.remove('jk-drawer-open');
      document.body.classList.remove('is-scroll-locked');
      if (lenis()) lenis().start();
      if (returnFocus && this.opener && this.opener.focus) this.opener.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------- sticky bar */
  class JKStickyBar extends HTMLElement {
    connectedCallback() {
      this.state = { hero: true, quote: false, footer: false };
      const hero = document.querySelector('[data-hero]') || document.querySelector('.jk-main > .shopify-section');
      const quote = document.getElementById('quote');
      const footer = document.querySelector('[data-footer]');
      this.io = new IntersectionObserver((entries) => {
        for (const en of entries) this.state[en.target.dataset.jkStickyRole] = en.isIntersecting;
        const show = !this.state.hero && !this.state.quote && !this.state.footer;
        this.classList.toggle('is-visible', show);
        // Off-screen buttons must not be tabbable.
        if (show) this.removeAttribute('inert'); else this.setAttribute('inert', '');
      });
      [[hero, 'hero'], [quote, 'quote'], [footer, 'footer']].forEach(([el, role]) => {
        if (!el) { this.state[role] = role === 'hero' ? false : false; return; }
        el.dataset.jkStickyRole = role;
        this.io.observe(el);
      });
      this.setAttribute('inert', '');
    }
    disconnectedCallback() { if (this.io) this.io.disconnect(); }
  }

  /* -------------------------------------------------------------- accordion
     Items: [data-accordion-item] with .is-open; trigger: [data-accordion-trigger]
     (a real <button aria-expanded aria-controls>). Several may be open at once. */
  class JKAccordion extends HTMLElement {
    connectedCallback() {
      this.onClick = (e) => {
        const btn = e.target.closest('[data-accordion-trigger]');
        if (!btn || !this.contains(btn)) return;
        const item = btn.closest('[data-accordion-item]');
        const open = !item.classList.contains('is-open');
        item.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', String(open));
        // Heights changed: let scroll-driven motion recompute once the panel settles.
        clearTimeout(this.t);
        this.t = setTimeout(() => window.JKMotion && window.JKMotion.refresh(), 950);
      };
      this.addEventListener('click', this.onClick);
    }
    disconnectedCallback() { this.removeEventListener('click', this.onClick); clearTimeout(this.t); }
  }

  /* ------------------------------------------------------------- quote form
     Inline validation (on blur, then live), error summary with links to fields,
     honeypot, timing trap, Business name shown only for commercial on Home.
     Without JS the form posts natively with the browser's own required checks. */
  const MIN_FILL_MS = 3000;
  class JKQuoteForm extends HTMLElement {
    connectedCallback() {
      this.form = this.querySelector('form');
      // A Shopify post-back (success or errors) is surfaced by <jk-quote-modal>, which
      // opens the popup and moves focus. Outside a popup, bring the confirmation into view.
      const success = this.querySelector('[data-form-success]');
      if (success) {
        if (!this.closest('jk-quote-modal')) {
          requestAnimationFrame(() => {
            success.scrollIntoView({ block: 'center' });
            success.focus({ preventScroll: true });
          });
        }
        return;
      }
      if (!this.form) return;
      this.form.noValidate = true;
      this.startedAt = Date.now();
      this.summary = this.querySelector('[data-form-summary]');
      this.submitBtn = this.form.querySelector('[type="submit"]');

      // Business name follows the property type on Home (radio tiles).
      this.business = this.form.querySelector('[data-show-when-commercial]');
      if (this.business && this.form.querySelector('[data-property-type]')) {
        this.sync = () => {
          const on = this.form.querySelector('[data-property-type]:checked');
          this.business.hidden = !(on && on.hasAttribute('data-commercial'));
        };
        this.form.addEventListener('change', this.sync);
        this.sync();
      }

      this.onBlur = (e) => {
        const f = e.target;
        if (!f.matches || !f.matches('.jk-field__input')) return;
        f.dataset.touched = '1';
        this.check(f);
      };
      this.onInput = (e) => {
        const f = e.target;
        // A radio choice is a complete answer: check it straight away.
        if (f.type === 'radio') f.dataset.touched = '1';
        if (f.dataset && f.dataset.touched) this.check(f);
      };
      this.onSubmit = (e) => this.submit(e);
      this.form.addEventListener('focusout', this.onBlur);
      this.form.addEventListener('input', this.onInput);
      this.form.addEventListener('change', this.onInput);
      this.form.addEventListener('submit', this.onSubmit);
    }
    disconnectedCallback() {
      if (!this.form) return;
      this.form.removeEventListener('focusout', this.onBlur);
      this.form.removeEventListener('input', this.onInput);
      this.form.removeEventListener('change', this.onInput);
      this.form.removeEventListener('submit', this.onSubmit);
      if (this.sync) this.form.removeEventListener('change', this.sync);
    }
    /* Required controls to validate: text inputs, plus one representative per radio group. */
    requiredFields() {
      const seen = new Set();
      return Array.from(this.form.querySelectorAll('.jk-field__input[required], .jk-choice__input[required]')).filter((f) => {
        if (f.type !== 'radio') return true;
        if (seen.has(f.name)) return false;
        seen.add(f.name);
        return true;
      });
    }
    problem(f) {
      if (!f.required || f.closest('[hidden]')) return '';
      if (f.type === 'radio') {
        const group = this.form.querySelectorAll(`input[type="radio"][name="${CSS.escape(f.name)}"]`);
        return Array.from(group).some((r) => r.checked) ? '' : f.dataset.error;
      }
      const v = (f.value || '').trim();
      if (!v) return f.dataset.error;
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return f.dataset.error;
      if (f.type === 'tel' && v.replace(/\D/g, '').length < 7) return f.dataset.error;
      return '';
    }
    check(f) {
      const msg = this.problem(f);
      const field = f.closest('[data-field]');
      const err = field && field.querySelector('.jk-field__error');
      if (field) field.classList.toggle('is-invalid', !!msg);
      const targets = f.type === 'radio' && field ? field.querySelectorAll('input[type="radio"]') : [f];
      targets.forEach((t) => { if (msg) t.setAttribute('aria-invalid', 'true'); else t.removeAttribute('aria-invalid'); });
      if (err) {
        if (msg && err.textContent !== msg) err.textContent = msg;
        err.hidden = !msg;
      }
      return !msg;
    }
    submit(e) {
      // Honeypot filled: a bot. Drop it quietly.
      const hp = this.form.querySelector('[data-honeypot]');
      if (hp && hp.value) { e.preventDefault(); return; }

      const fields = this.requiredFields();
      const bad = fields.filter((f) => { f.dataset.touched = '1'; return !this.check(f); });
      if (bad.length) {
        e.preventDefault();
        this.showSummary(bad);
        bad[0].focus();
        return;
      }
      if (this.summary) this.summary.hidden = true;

      // Timing trap: a real person rarely finishes in under 3s; if so, wait, then send.
      const elapsed = Date.now() - this.startedAt;
      if (elapsed < MIN_FILL_MS) {
        e.preventDefault();
        this.busy();
        setTimeout(() => this.form.submit(), MIN_FILL_MS - elapsed);
        return;
      }
      this.busy();
    }
    busy() {
      if (!this.submitBtn) return;
      this.submitBtn.setAttribute('aria-busy', 'true');
    }
    showSummary(bad) {
      if (!this.summary) return;
      const box = this.summary.querySelector('div');
      const title = box.querySelector('.jk-form__summary-title');
      box.innerHTML = '';
      box.appendChild(title);
      const ul = document.createElement('ul');
      bad.forEach((f) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = '#' + f.id;
        a.textContent = f.dataset.error;
        a.addEventListener('click', (ev) => { ev.preventDefault(); f.focus(); });
        li.appendChild(a);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      this.summary.hidden = false;
    }
  }

  /* ------------------------------------------------------------ quote popup
     <jk-quote-modal data-anchor="quote"> wraps a native <dialog> rendered open (so the
     form shows inline without JS). On upgrade it closes it and from then on only shows it
     with showModal(): the page goes inert, Esc closes, focus is kept inside and returns to
     the opener. Opens from [data-quote-open], from any link to "#<anchor>" on this page
     (header, hero, drawer, sticky bar, footer), on arrival with "#<anchor>" in the URL,
     and after a Shopify post-back so the visitor sees the success or the errors.
     The click listener runs in the capture phase so it wins over the anchor easing in
     jk-motion.js; opening waits a frame so a drawer closing on the same click (which
     unlocks scrolling) has finished first. */
  class JKQuoteModal extends HTMLElement {
    connectedCallback() {
      this.dialog = this.querySelector('dialog');
      if (!this.dialog || typeof this.dialog.showModal !== 'function') return;
      this.anchor = this.dataset.anchor || 'quote';
      if (this.dialog.open) this.dialog.close();
      const section = this.closest('.shopify-section') || this.parentElement;
      this.defaultOpener = section && section.querySelector('[data-quote-open]');

      this.isTrigger = (el) => {
        if (el.hasAttribute('data-quote-open')) return true;
        if (!el.matches('a[href*="#"]')) return false;
        const url = new URL(el.href, location.href);
        return url.pathname === location.pathname && decodeURIComponent(url.hash.slice(1)) === this.anchor;
      };
      this.onDocClick = (e) => {
        if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const t = e.target.closest('[data-quote-open], a[href*="#"]');
        if (!t || !this.isTrigger(t)) return;
        e.preventDefault();
        requestAnimationFrame(() => this.open(t));
      };
      document.addEventListener('click', this.onDocClick, true);

      this.onClick = (e) => {
        if (e.target.closest('[data-quote-close]')) { this.close(); return; }
        // A click that starts and ends on the scrim (outside the panel) closes.
        if (e.target === this.dialog && this.downOnScrim) this.close();
      };
      this.onDown = (e) => { this.downOnScrim = e.target === this.dialog; };
      this.onCancel = (e) => { e.preventDefault(); this.close(); };
      this.onKey = (e) => {
        if (e.key !== 'Tab') return;
        const items = Array.from(this.dialog.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null || el.getClientRects().length);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || !this.dialog.contains(document.activeElement) || document.activeElement === this.headingEl)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      };
      this.onClose = () => this.finish();
      this.dialog.addEventListener('click', this.onClick);
      this.dialog.addEventListener('pointerdown', this.onDown);
      this.dialog.addEventListener('cancel', this.onCancel);
      this.dialog.addEventListener('keydown', this.onKey);
      this.dialog.addEventListener('close', this.onClose);
      this.headingEl = this.dialog.querySelector('.jk-qm__title');

      // Theme editor: selecting the section shows the popup so it can be edited.
      this.onSelect = (e) => { if (e.target.contains(this)) this.open(); };
      this.onDeselect = (e) => { if (e.target.contains(this)) this.close(); };
      document.addEventListener('shopify:section:select', this.onSelect);
      document.addEventListener('shopify:section:deselect', this.onDeselect);

      const postBack = this.querySelector('[data-form-success], [data-form-summary]:not([hidden])');
      if (postBack || location.hash === '#' + this.anchor) this.whenLoaderGone(() => this.open(null, !!postBack));
    }
    disconnectedCallback() {
      document.removeEventListener('click', this.onDocClick, true);
      document.removeEventListener('shopify:section:select', this.onSelect);
      document.removeEventListener('shopify:section:deselect', this.onDeselect);
      if (this.dialog && this.dialog.open) { this.dialog.close(); this.finish(); }
    }
    /* The first-visit loader covers the page; the top layer would sit above it. Wait. */
    whenLoaderGone(fn) {
      const html = document.documentElement;
      const up = () => html.classList.contains('jk-loading') && !html.classList.contains('jk-loader-out');
      if (!up()) { requestAnimationFrame(fn); return; }
      const mo = new MutationObserver(() => { if (!up()) { mo.disconnect(); setTimeout(fn, 400); } });
      mo.observe(html, { attributes: true, attributeFilter: ['class'] });
    }
    open(opener, postBack) {
      if (this.dialog.open) return;
      clearTimeout(this.closeTimer);
      this.dialog.classList.remove('is-closing');
      this.opener = (opener && opener.isConnected && opener.offsetParent !== null) ? opener : this.defaultOpener;
      this.dialog.showModal();
      cursorInto(this.dialog);
      document.documentElement.classList.add('jk-modal-open');
      document.body.classList.add('is-scroll-locked');
      if (lenis()) lenis().stop();
      // Focus the result of a post-back, else the title: never an input, which would
      // throw the phone keyboard up over the form before the visitor has read it.
      const target = this.querySelector('[data-form-success]') || (postBack && this.querySelector('[data-form-summary]:not([hidden])')) || this.headingEl;
      if (target) target.focus({ preventScroll: true });
      const body = this.dialog.querySelector('.jk-qm__body');
      if (body && !this.querySelector('[data-form-summary]:not([hidden])')) body.scrollTop = 0;
    }
    close() {
      if (!this.dialog.open || this.dialog.classList.contains('is-closing')) return;
      if (!document.documentElement.classList.contains('jk-motion-on')) { this.dialog.close(); return; }
      this.dialog.classList.add('is-closing');
      this.closeTimer = setTimeout(() => this.dialog.close(), 380);
    }
    finish() {
      cursorInto(document.body);
      this.dialog.classList.remove('is-closing');
      document.documentElement.classList.remove('jk-modal-open');
      document.body.classList.remove('is-scroll-locked');
      if (lenis()) lenis().start();
      if (this.opener && this.opener.isConnected) this.opener.focus({ preventScroll: true });
    }
  }

  /* ---------------------------------------------------------------- gallery
     Phones: the track is a native scroll-snap carousel; we only mirror its position into
     the dots (aria-current) and the progress hairline. Lightbox: native <dialog>
     (showModal keeps focus inside, Esc closes, focus returns to the opener); arrow keys
     and horizontal swipe move; it opens from the tile's position (FLIP on transform). */
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  class JKGallery extends HTMLElement {
    connectedCallback() {
      this.track = this.querySelector('[data-gallery-track]');
      this.items = Array.from(this.querySelectorAll('[data-gallery-item]'));
      this.dots = Array.from(this.querySelectorAll('[data-gallery-dot]'));
      this.bar = this.querySelector('[data-gallery-progress]');
      this.dialog = this.querySelector('[data-lightbox]');
      this.slides = Array.from(this.querySelectorAll('[data-lightbox-slide]'));
      this.counter = this.querySelector('[data-lightbox-count]');
      this.index = 0;

      this.onScroll = () => {
        if (this.ticking) return;
        this.ticking = true;
        requestAnimationFrame(() => {
          this.ticking = false;
          const max = this.track.scrollWidth - this.track.clientWidth;
          if (this.bar) this.bar.style.transform = `scaleX(${max > 0 ? this.track.scrollLeft / max : 1})`;
          const step = this.items[1] ? this.items[1].offsetLeft - this.items[0].offsetLeft : 1;
          const i = Math.max(0, Math.min(this.items.length - 1, Math.round(this.track.scrollLeft / step)));
          this.dots.forEach((d, k) => { if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
        });
      };
      this.track.addEventListener('scroll', this.onScroll, { passive: true });
      this.onScroll();

      this.onClick = (e) => {
        const dot = e.target.closest('[data-gallery-dot]');
        if (dot) {
          const it = this.items[+dot.dataset.galleryDot];
          this.track.scrollTo({ left: it.offsetLeft - this.items[0].offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' });
          return;
        }
        const open = e.target.closest('[data-gallery-open]');
        if (open) { this.open(+open.dataset.galleryOpen, open); return; }
        if (e.target.closest('[data-lightbox-close]')) { this.dialog.close(); return; }
        if (e.target.closest('[data-lightbox-prev]')) { this.show(this.index - 1); return; }
        if (e.target.closest('[data-lightbox-next]')) { this.show(this.index + 1); return; }
        // A click on the dark area around the photo closes it.
        if (e.target === this.dialog || e.target.classList.contains('jk-lightbox__inner')) this.dialog.close();
      };
      this.addEventListener('click', this.onClick);

      this.onKey = (e) => {
        if (!this.dialog.open) return;
        if (e.key === 'ArrowRight') { e.preventDefault(); this.show(this.index + 1); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); this.show(this.index - 1); }
        // A modal <dialog> makes the page inert, but Tab can still leave for the browser
        // chrome after the last button; keep it cycling inside (spec: focus-trapped).
        if (e.key === 'Tab') {
          const items = Array.from(this.dialog.querySelectorAll('button')).filter((el) => el.offsetParent !== null);
          if (!items.length) return;
          const first = items[0], last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      };
      this.dialog.addEventListener('keydown', this.onKey);
      this.dialog.addEventListener('close', () => {
        cursorInto(document.body);
        document.body.classList.remove('is-scroll-locked');
        if (lenis()) lenis().start();
      });

      // Swipe in the lightbox.
      const frame = this.querySelector('[data-lightbox-frame]');
      let x0 = null;
      frame.addEventListener('pointerdown', (e) => { x0 = e.clientX; }, { passive: true });
      frame.addEventListener('pointerup', (e) => {
        if (x0 === null) return;
        const dx = e.clientX - x0;
        x0 = null;
        if (Math.abs(dx) > 50) this.show(this.index + (dx < 0 ? 1 : -1));
      }, { passive: true });
    }
    disconnectedCallback() {
      if (this.track) this.track.removeEventListener('scroll', this.onScroll);
      this.removeEventListener('click', this.onClick);
      if (this.dialog && this.dialog.open) this.dialog.close();
    }
    show(i) {
      const n = this.slides.length;
      this.index = (i + n) % n;
      this.slides.forEach((s, k) => { s.hidden = k !== this.index; });
      if (this.counter) this.counter.textContent = (this.dialog.dataset.countLabel || '').replace('__i__', String(this.index + 1));
      return this.slides[this.index];
    }
    open(i, tile) {
      const slide = this.show(i);
      document.body.classList.add('is-scroll-locked');
      if (lenis()) lenis().stop();
      this.dialog.showModal();
      cursorInto(this.dialog);
      if (reducedMotion() || !tile) return;
      // FLIP: start the photo at the tile's box, then let it settle into place.
      const from = tile.getBoundingClientRect();
      const img = slide.querySelector('img');
      const run = () => {
        const to = img.getBoundingClientRect();
        if (!to.width || !to.height) return;
        img.animate([
          { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.6 },
          { transform: 'none', opacity: 1 },
        ], { duration: 650, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      };
      if (img.complete && img.naturalWidth) run(); else img.addEventListener('load', run, { once: true });
    }
  }

  /* ----------------------------------------------------------- testimonials
     Carousel mode only (> 3 quotes): auto-advances every N seconds, pauses on hover and
     focus, stops for good once the visitor uses a dot. Inactive slides are inert +
     aria-hidden so their content cannot be tabbed to or read out of place. aria-live is
     "off" while auto-playing and "polite" once the visitor is in control. No auto-advance
     under reduced motion. */
  class JKTestimonials extends HTMLElement {
    connectedCallback() {
      if (this.dataset.mode !== 'carousel') return;
      this.track = this.querySelector('[data-quotes-track]');
      this.slides = Array.from(this.querySelectorAll('[data-quote-slide]'));
      this.dots = Array.from(this.querySelectorAll('[data-quote-dot]'));
      this.i = 0;
      this.interval = (parseInt(this.dataset.interval, 10) || 7) * 1000;
      this.go(0);
      this.onClick = (e) => {
        const d = e.target.closest('[data-quote-dot]');
        if (!d) return;
        this.manual = true;
        this.stop();
        this.track.setAttribute('aria-live', 'polite');
        this.go(+d.dataset.quoteDot);
      };
      this.addEventListener('click', this.onClick);
      this.pause = () => this.stop();
      this.resume = () => { if (!this.manual && !this.contains(document.activeElement)) this.start(); };
      this.addEventListener('mouseenter', this.pause);
      this.addEventListener('mouseleave', this.resume);
      this.addEventListener('focusin', this.pause);
      this.addEventListener('focusout', () => setTimeout(this.resume, 0));
      // Only advance while on screen.
      this.io = new IntersectionObserver(([en]) => { if (en.isIntersecting) this.resume(); else this.stop(); });
      this.io.observe(this);
    }
    disconnectedCallback() { this.stop(); if (this.io) this.io.disconnect(); }
    start() {
      if (reducedMotion() || this.timer) return;
      this.timer = setInterval(() => this.go(this.i + 1), this.interval);
    }
    stop() { clearInterval(this.timer); this.timer = null; }
    go(n) {
      const len = this.slides.length;
      this.i = (n + len) % len;
      this.track.style.setProperty('--slide', String(this.i));
      this.slides.forEach((s, k) => {
        const on = k === this.i;
        s.toggleAttribute('inert', !on);
        if (on) s.removeAttribute('aria-hidden'); else s.setAttribute('aria-hidden', 'true');
      });
      this.dots.forEach((d, k) => { if (k === this.i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    }
  }

  customElements.define('jk-testimonials', JKTestimonials);
  customElements.define('jk-gallery', JKGallery);
  customElements.define('jk-accordion', JKAccordion);
  customElements.define('jk-quote-form', JKQuoteForm);
  customElements.define('jk-quote-modal', JKQuoteModal);
  customElements.define('jk-header', JKHeader);
  customElements.define('jk-drawer', JKDrawer);
  customElements.define('jk-sticky-bar', JKStickyBar);

  /* "#quote" links on a page without a quote section go to the home page's form. */
  function fixQuoteAnchors(root) {
    root.querySelectorAll('a[href^="#"]').forEach((a) => {
      const id = a.getAttribute('href').slice(1);
      if (id && !document.getElementById(id)) a.setAttribute('href', '/#' + id);
    });
  }
  const ready = () => fixQuoteAnchors(document);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  document.addEventListener('shopify:section:load', (e) => fixQuoteAnchors(e.target));
})();
