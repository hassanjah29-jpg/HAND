/* HAND — Motion FX engine.
   A tiny spring-physics + motion-value layer inspired by motion.dev,
   tuned energetic/playful for a younger audience. Powers:
     • velocity-reactive infinite marquee  (.logo-strip[data-marquee])
     • drag-to-explore testimonials        (.drag-carousel[data-drag])
     • split-text spring reveals           ([data-split])
     • spring magnetic buttons + cards     (.btn-primary, .magnetic)
   Everything degrades: no JS → full static content; reduced motion →
   no springs, no drag inertia, no marquee, words shown in full. */

(function () {
  "use strict";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ---------- One shared rAF loop ---------- */
  var loopFns = [];
  var looping = false;
  var prev = 0;

  function frame(t) {
    var dt = prev ? (t - prev) / 1000 : 0.016;
    if (dt > 1 / 30) dt = 1 / 30;       // clamp after tab-switch / jank
    prev = t;
    for (var i = loopFns.length - 1; i >= 0; i--) {
      if (loopFns[i](dt, t) === false) loopFns.splice(i, 1);
    }
    if (loopFns.length) {
      requestAnimationFrame(frame);
    } else {
      looping = false;
      prev = 0;
    }
  }

  function addLoop(fn) {
    loopFns.push(fn);
    if (!looping) { looping = true; prev = 0; requestAnimationFrame(frame); }
  }

  /* ---------- Spring (semi-implicit Euler) ----------
     stiffness ↑ = snappier; damping ↓ = bouncier. */
  function Spring(stiffness, damping, mass) {
    this.s = stiffness; this.d = damping; this.m = mass || 1;
    this.x = 0; this.v = 0; this.target = 0;
  }
  Spring.prototype.set = function (t) { this.target = t; };
  Spring.prototype.jump = function (t) { this.x = this.target = t; this.v = 0; };
  Spring.prototype.step = function (dt) {
    var f = -this.s * (this.x - this.target) - this.d * this.v;
    this.v += (f / this.m) * dt;
    this.x += this.v * dt;
    return this.x;
  };
  Spring.prototype.settled = function () {
    return Math.abs(this.v) < 0.01 && Math.abs(this.x - this.target) < 0.05;
  };

  function inView(el, margin) {
    margin = margin || 0;
    var r = el.getBoundingClientRect();
    return r.bottom > -margin && r.top < window.innerHeight + margin;
  }

  /* ============================================================
     1. VELOCITY-REACTIVE INFINITE MARQUEE
     Auto-scrolls; scroll velocity adds speed + a shear (skewX),
     and fast upward scroll can briefly reverse it.
     ============================================================ */
  function initMarquee(strip) {
    var track = strip.querySelector(".marquee-track");
    if (!track) return;

    var baseSpeed = parseFloat(strip.getAttribute("data-speed")) || 46; // px/s, leftward
    var oneSet = track.scrollWidth;
    if (!oneSet) return;

    // Tile the set until it comfortably overfills the viewport (seamless wrap).
    var html = track.innerHTML;
    var reps = Math.ceil((strip.clientWidth * 2) / oneSet) + 1;
    var buf = "";
    for (var i = 0; i < reps; i++) buf += html;
    track.innerHTML = buf;
    var setWidth = oneSet;

    var offset = 0;
    var scrollVel = 0;          // px/s from page scroll, decays
    var lastY = window.scrollY;
    var lastT = performance.now();
    var visible = true;

    window.addEventListener("scroll", function () {
      var y = window.scrollY, now = performance.now();
      var dtm = (now - lastT) || 16;
      scrollVel = ((y - lastY) / dtm) * 1000;
      lastY = y; lastT = now;
    }, { passive: true });

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }, { threshold: 0 }).observe(strip);
    }

    addLoop(function (dt) {
      if (!visible || document.hidden) return true;
      scrollVel *= 0.90;                                  // ease the kick back to rest
      var speed = baseSpeed + scrollVel * 0.45;           // scroll feeds the belt
      offset -= speed * dt;
      offset = offset % setWidth;
      if (offset > 0) offset -= setWidth;
      var skew = Math.max(-9, Math.min(9, scrollVel * 0.018));
      track.style.transform = "translate3d(" + offset.toFixed(2) + "px,0,0) skewX(" + skew.toFixed(2) + "deg)";
      return true;
    });
  }

  /* ============================================================
     2. DRAG-TO-EXPLORE CAROUSEL  (spring rubber-band + inertia)
     ============================================================ */
  function initDrag(wrap) {
    var track = wrap.querySelector(".drag-track");
    if (!track) return;

    wrap.classList.add("drag-live");      // CSS switches off native overflow scroll
    var x = 0, vel = 0;
    var min = 0, max = 0;
    var dragging = false, startX = 0, startPos = 0, lastX = 0, lastT = 0;
    var inertiaOn = false;

    function bounds() { max = 0; min = Math.min(0, wrap.clientWidth - track.scrollWidth); }
    bounds();
    window.addEventListener("resize", function () { bounds(); if (x < min) x = min; apply(); });

    function apply() { track.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0)"; }

    function rubber(p) {
      if (p > max) return max + (p - max) * 0.35;
      if (p < min) return min + (p - min) * 0.35;
      return p;
    }

    track.addEventListener("pointerdown", function (e) {
      dragging = true; inertiaOn = false;
      track.setPointerCapture(e.pointerId);
      startX = e.clientX; startPos = x; lastX = e.clientX; lastT = performance.now(); vel = 0;
      wrap.classList.add("grabbing");
    });
    track.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      x = rubber(startPos + (e.clientX - startX));
      apply();
      var now = performance.now(), dtm = (now - lastT) || 16;
      vel = ((e.clientX - lastX) / dtm) * 1000;
      lastX = e.clientX; lastT = now;
    });
    function release() {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove("grabbing");
      if (inertiaOn) return;
      inertiaOn = true;
      addLoop(function (dt) {
        if (dragging) { inertiaOn = false; return false; }
        if (x > max) { vel += (-220 * (x - max) - 30 * vel) * dt; }      // spring back over the top edge
        else if (x < min) { vel += (-220 * (x - min) - 30 * vel) * dt; }  // …or the bottom edge
        else { vel *= Math.pow(0.92, dt * 60); }                          // free glide with friction
        x += vel * dt;
        apply();
        if (Math.abs(vel) < 6 && x <= max + 0.5 && x >= min - 0.5) {
          x = Math.max(min, Math.min(max, x)); apply(); inertiaOn = false; return false;
        }
        return true;
      });
    }
    track.addEventListener("pointerup", release);
    track.addEventListener("pointercancel", release);
    // Prevent click-throughs after a real drag
    track.addEventListener("click", function (e) {
      if (Math.abs(x - startPos) > 6 && !dragging) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  /* ============================================================
     3. SPLIT-TEXT SPRING REVEAL  (per-word mask + back-ease rise)
     ============================================================ */
  function splitWords(el) {
    if (el.getAttribute("data-split-done")) return;
    var words = el.textContent.trim().split(/\s+/);
    el.textContent = "";
    el.classList.add("split");
    words.forEach(function (word, i) {
      var outer = document.createElement("span");
      outer.className = "split-word";
      var inner = document.createElement("span");
      inner.className = "split-inner";
      inner.textContent = word;
      inner.style.transitionDelay = (i * 55) + "ms";
      outer.appendChild(inner);
      el.appendChild(outer);
      if (i < words.length - 1) el.appendChild(document.createTextNode(" "));
    });
    el.setAttribute("data-split-done", "1");
  }
  function playSplit(el) {
    el.classList.add("split-in");
    // After the longest word lands, drop the mask so descenders never clip.
    var n = el.querySelectorAll(".split-word").length;
    setTimeout(function () { el.classList.add("split-open"); }, 700 + n * 55);
  }

  /* ============================================================
     4. SPRING MAGNETIC  (buttons follow the cursor with bounce)
     ============================================================ */
  function initMagnetic(el, opts) {
    opts = opts || {};
    var pull = opts.pull || 0.4, max = opts.max || 8, scaleTo = opts.scale || 1;
    var sx = new Spring(opts.s || 170, opts.d || 17, 1);
    var sy = new Spring(opts.s || 170, opts.d || 17, 1);
    var sc = new Spring(220, 22, 1); sc.jump(1);
    var on = false, hovering = false;

    function ensure() {
      if (on) return; on = true;
      el.style.willChange = "transform";
      addLoop(function (dt) {
        sx.step(dt); sy.step(dt); sc.step(dt);
        el.style.transform = "translate(" + sx.x.toFixed(2) + "px," + sy.x.toFixed(2) + "px) scale(" + sc.x.toFixed(3) + ")";
        if (!hovering && sx.settled() && sy.settled() && sc.settled()) {
          el.style.transform = ""; el.style.willChange = ""; on = false; return false;
        }
        return true;
      });
    }
    el.addEventListener("mouseenter", function () { hovering = true; sc.set(scaleTo); ensure(); });
    el.addEventListener("mousemove", function (e) {
      var r = el.getBoundingClientRect();
      var dx = (e.clientX - (r.left + r.width / 2)) * pull;
      var dy = (e.clientY - (r.top + r.height / 2)) * pull * 1.15;
      sx.set(Math.max(-max, Math.min(max, dx)));
      sy.set(Math.max(-max, Math.min(max, dy)));
      ensure();
    });
    el.addEventListener("mouseleave", function () {
      hovering = false; sx.set(0); sy.set(0); sc.set(1); ensure();
    });
  }

  /* ============================================================
     5. SCROLL-VELOCITY SKEW  (motion.dev "3D plane" feel)
     Scroll speed writes a clamped skew angle to --sv on <html>;
     opt-in elements (.vel-skew) shear with it and ease back to flat.
     ============================================================ */
  function initScrollSkew() {
    var root = document.documentElement;
    var sp = new Spring(130, 13, 1);     // underdamped → overshoots zero, then settles flat
    var on = false;
    var lastY = window.scrollY, lastT = performance.now();

    function tick(dt) {
      sp.step(dt);
      sp.target *= Math.pow(0.80, dt * 60);            // target bleeds to flat between scroll events
      root.style.setProperty("--sv", sp.x.toFixed(3) + "deg");
      if (Math.abs(sp.x) < 0.01 && Math.abs(sp.v) < 0.02 && Math.abs(sp.target) < 0.01) {
        root.style.setProperty("--sv", "0deg"); on = false; return false;
      }
      return true;
    }
    window.addEventListener("scroll", function () {
      var y = window.scrollY, now = performance.now(), dtm = (now - lastT) || 16;
      sp.set(Math.max(-4.5, Math.min(4.5, ((y - lastY) / dtm) * 1000 * 0.004)));
      lastY = y; lastT = now;
      if (!on) { on = true; addLoop(tick); }
    }, { passive: true });
  }

  /* ============================================================
     6. CUSTOM SPRING CURSOR  (dot tracks instantly; ring lags on a spring,
     swells over interactive targets). Fine pointers only.
     ============================================================ */
  function initCursor() {
    var dot = document.createElement("div"); dot.className = "cursor-dot"; dot.setAttribute("aria-hidden", "true");
    var ring = document.createElement("div"); ring.className = "cursor-ring"; ring.setAttribute("aria-hidden", "true");
    document.body.appendChild(ring); document.body.appendChild(dot);
    document.documentElement.classList.add("has-cursor");

    var rx = new Spring(240, 26, 1), ry = new Spring(240, 26, 1);
    var on = false, lastX = null, lastY = null;

    // Show the cursor INSTANTLY on a fresh page (navigation/reload) at its last
    // known position — don't wait for the first mouse move, so it "travels".
    var sx0 = parseFloat(sessionStorage.getItem("handCursorX"));
    var sy0 = parseFloat(sessionStorage.getItem("handCursorY"));
    var startX = isNaN(sx0) ? window.innerWidth / 2 : sx0;
    var startY = isNaN(sy0) ? window.innerHeight / 2 : sy0;
    rx.jump(startX); ry.jump(startY);
    dot.style.transform = "translate(" + startX + "px," + startY + "px) translate(-50%,-50%)";
    ring.style.transform = "translate(" + startX + "px," + startY + "px) translate(-50%,-50%)";
    document.documentElement.classList.add("cursor-active");

    function tick(dt) {
      rx.step(dt); ry.step(dt);
      ring.style.transform = "translate(" + rx.x.toFixed(1) + "px," + ry.x.toFixed(1) + "px) translate(-50%,-50%)";
      if (rx.settled() && ry.settled()) { on = false; return false; }
      return true;
    }

    window.addEventListener("mousemove", function (e) {
      lastX = e.clientX; lastY = e.clientY;
      dot.style.transform = "translate(" + e.clientX + "px," + e.clientY + "px) translate(-50%,-50%)";
      rx.set(e.clientX); ry.set(e.clientY);
      document.documentElement.classList.add("cursor-active");
      if (!on) { on = true; addLoop(tick); }
    }, { passive: true });

    // Remember the last position so the cursor reappears in place on the next page.
    function savePos() {
      try { if (lastX != null) { sessionStorage.setItem("handCursorX", lastX); sessionStorage.setItem("handCursorY", lastY); } } catch (e) {}
    }
    window.addEventListener("pagehide", savePos);
    window.addEventListener("beforeunload", savePos);

    var hot = "a,button,.card,.chip,summary,input,textarea,select,[role=button],.drag-track,.orbital-node";
    document.addEventListener("mouseover", function (e) {
      if (e.target.closest && e.target.closest(hot)) document.documentElement.classList.add("cursor-hot");
    });
    document.addEventListener("mouseout", function (e) {
      if (e.target.closest && e.target.closest(hot)) document.documentElement.classList.remove("cursor-hot");
    });
    document.addEventListener("mousedown", function () { document.documentElement.classList.add("cursor-down"); });
    document.addEventListener("mouseup", function () { document.documentElement.classList.remove("cursor-down"); });
    document.documentElement.addEventListener("mouseleave", function () { document.documentElement.classList.remove("cursor-active"); });
    document.documentElement.addEventListener("mouseenter", function () { document.documentElement.classList.add("cursor-active"); });
  }

  /* ============================================================
     7. STICKY-STACK DECK  (Work) — each card sticks; the one being
     covered recedes slightly (scale + fade) for a deck feel.
     ============================================================ */
  function initStackDeck() {
    var cards = Array.prototype.slice.call(document.querySelectorAll(".work-deck .deck-card"));
    if (cards.length < 2) return;
    var queued = false;
    function topGap() { return Math.max(92, Math.min(120, window.innerHeight * 0.12)); }
    function update() {
      queued = false;
      var T = topGap(), vh = window.innerHeight;
      for (var i = 0; i < cards.length - 1; i++) {
        var nt = cards[i + 1].getBoundingClientRect().top;
        var prog = Math.min(Math.max((vh - nt) / (vh - T), 0), 1); // 0 → next card at bottom, 1 → it reached the stick line
        cards[i].style.transform = "scale(" + (1 - prog * 0.05).toFixed(3) + ")";
        cards[i].style.opacity = (1 - prog * 0.22).toFixed(3);
      }
      var last = cards[cards.length - 1];
      last.style.transform = ""; last.style.opacity = "";
    }
    function onScroll() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    update();
  }

  /* ---------- Boot ---------- */
  document.addEventListener("DOMContentLoaded", function () {

    // Split-text: prepare all, reveal on scroll-in (hero plays on load).
    var splits = Array.prototype.slice.call(document.querySelectorAll("[data-split]"));
    splits.forEach(splitWords);
    if (reduced) {
      splits.forEach(function (el) { el.classList.add("split-in", "split-open"); });
    } else if ("IntersectionObserver" in window) {
      var splitIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          playSplit(en.target); splitIO.unobserve(en.target);
        });
      }, { threshold: 0.2, rootMargin: "0px 0px -8% 0px" });
      splits.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 0.9) {           // already on-screen at load → cascade in
          setTimeout(function () { playSplit(el); }, 120);
        } else {
          splitIO.observe(el);
        }
      });
    } else {
      splits.forEach(function (el) { el.classList.add("split-in", "split-open"); });
    }

    if (reduced) return;   // springs / drag / marquee are motion — stop here

    document.querySelectorAll(".logo-strip[data-marquee]").forEach(initMarquee);
    document.querySelectorAll("[data-drag]").forEach(initDrag);
    if (document.querySelector(".vel-skew")) initScrollSkew();
    if (document.querySelector(".work-deck")) initStackDeck();

    if (fine) {
      initCursor();
      document.querySelectorAll(".btn-primary").forEach(function (b) { initMagnetic(b, { pull: 0.45, max: 9, scale: 1.05 }); });
      // One card hover for the whole site: every .card gets the spring magnetic —
      // except forms / cards holding form controls (a drifting form is bad UX).
      document.querySelectorAll(".card").forEach(function (c) {
        if (c.tagName === "FORM" || c.querySelector("input, textarea, select, button")) return;
        c.classList.add("magnetic");
        initMagnetic(c, { pull: 0.18, max: 7, scale: 1.025, s: 150, d: 16 });
      });
    }
  });
})();
