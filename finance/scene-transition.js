/* Refract the selected section's poster without sampling or delaying the ledger. */
(() => {
  'use strict';
  const root = document.documentElement;
  const wallet = document.getElementById('wallet-root');
  const canvas = document.getElementById('scene-transition');
  if (!canvas || !wallet) return;
  const layer = canvas.parentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const surface = document.createElement('canvas');
  let context, source, frame = 0, fallback = null, cached = null, navigation = null;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const canAnimate = () => root.dataset.motion === 'on' && !reduced.matches &&
    !navigator.connection?.saveData && !wallet.hidden && !document.hidden && !document.querySelector('dialog[open]');

  const selection = () => (wallet.dataset.view || 'overview') + ':' + (root.dataset.sky || 'day');

  function poster(key) {
    if (cached?.key === key) return cached.image;
    const url = getComputedStyle(layer, '::before').backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
    if (!url) return null;
    const image = new Image();
    image.src = url;
    cached = {key, image};
    return image;
  }

  function decoded(image) {
    if (image.decode) return image.decode();
    if (image.complete) return image.naturalWidth ? Promise.resolve() : Promise.reject();
    return new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
  }

  function framing() {
    const style = getComputedStyle(layer);
    const position = (name, defaultValue) => {
      const number = parseFloat(style.getPropertyValue(name));
      return Number.isFinite(number) ? clamp(number / 100, 0, 1) : defaultValue;
    };
    return {x: position('--scene-x', 0.5), y: position('--scene-y', 0.62)};
  }

  function stop() {
    navigation = null;
    cancelAnimationFrame(frame);
    frame = 0;
    fallback?.cancel();
    fallback = null;
    canvas.hidden = true;
    delete canvas.dataset.running;
    canvas.style.removeProperty('opacity');
  }

  function glide() {
    if (typeof layer.animate !== 'function') { stop(); return; }
    fallback = layer.animate([{transform: 'scale(1.025)'}, {transform: 'scale(1)'}],
      {duration: 380, easing: 'cubic-bezier(.2,.7,.3,1)'});
    fallback.onfinish = stop;
  }

  async function start(event) {
    stop();
    if (!canAnimate()) return;
    const request = {key:selection(), time:performance.now()};
    navigation = request;
    const img = poster(request.key);
    if (!img) { glide(); return; }
    try { await decoded(img); }
    catch {
      if (navigation === request && canAnimate()) glide();
      return;
    }
    // Decode can finish after another tab or theme has already replaced this one.
    if (navigation !== request || selection() !== request.key || !canAnimate()) return;
    const bounds = layer.getBoundingClientRect();
    const duration = bounds.width < 640 ? 540 : 620;
    if (!bounds.width || !bounds.height || bounds.bottom <= 0 || performance.now() - request.time >= duration) {
      stop(); return;
    }
    context ??= canvas.getContext('2d', {alpha:false});
    source ??= surface.getContext('2d', {alpha:false});
    if (!context || !source) { glide(); return; }

    // A bounded raster keeps the same frame budget on high-density phones.
    const scale = Math.min(1, 1024 / bounds.width, 560 / bounds.height);
    const w = Math.max(1, Math.round(bounds.width * scale));
    const h = Math.max(1, Math.round(bounds.height * scale));
    canvas.width = surface.width = w;
    canvas.height = surface.height = h;
    const crop = framing();
    const point = event.detail?.point;
    const x = w * (point ? clamp((point.x - bounds.left) / bounds.width, .08, .92) : .52);
    const y = h * (point ? clamp((point.y - bounds.top) / bounds.height, .35, .72) : .57);
    const reach = Math.max(x, w - x), band = Math.max(40, w * .18);
    const strength = Math.min(17, h * .067, w * .029);
    canvas.hidden = false;
    canvas.dataset.running = 'true';

    function paint(now) {
      const t = clamp((now - request.time) / duration, 0, 1);
      if (t >= 1) { stop(); return; }
      const settle = (1 - t) ** 3;
      const cover = Math.max(w / img.naturalWidth, h / img.naturalHeight) * (1 + .025 * settle);
      const iw = img.naturalWidth * cover, ih = img.naturalHeight * cover;
      source.drawImage(img, (w - iw) * crop.x, (h - ih) * crop.y, iw, ih);
      context.drawImage(surface, 0, 0);
      const crest = (reach + band) * (1 - (1 - t) ** 1.45);
      const amplitude = strength * Math.sin(Math.PI * t) ** .7;
      // Split each affected column at the ripple's origin. Its two halves stretch
      // together, so the horizon bends continuously and the image edges stay fixed.
      const step = Math.max(2, Math.round(w / 260));
      for (let left = 0; left < w; left += step) {
        const offset = left + step / 2 - x;
        const phase = (Math.abs(offset) - crest) / band;
        if (Math.abs(phase) >= 1) continue;
        const wave = (.5 + .5 * Math.cos(Math.PI * phase)) * Math.cos(phase * Math.PI * 1.5);
        const bend = wave * amplitude;
        const strip = Math.min(step, w - left);
        const sample = clamp(left - Math.sign(offset) * bend * .45, 0, w - strip);
        const joint = clamp(Math.round(y + bend), 1, h - 1);
        context.drawImage(surface, sample, 0, strip, y, left, 0, strip, joint);
        context.drawImage(surface, sample, y, strip, h - y, left, joint, strip, h - joint);
      }
      canvas.style.opacity = String(Math.min(1, (1 - t) / .25));
      frame = requestAnimationFrame(paint);
    }
    paint(performance.now());
  }

  function sync() {
    if (!canAnimate()) { stop(); return; }
    const key = selection();
    if (navigation && navigation.key !== key) stop();
    poster(key);
  }
  window.addEventListener('wallet:beforeviewchange', stop);
  window.addEventListener('wallet:viewchange', start);
  window.addEventListener('pagehide', stop);
  window.addEventListener('resize', stop);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  navigator.connection?.addEventListener?.('change', sync);
  const observer = new MutationObserver(sync);
  observer.observe(root, {attributes:true, attributeFilter:['data-motion','data-sky']});
  observer.observe(wallet, {attributes:true, attributeFilter:['hidden','data-view']});
  for (const dialog of document.querySelectorAll('dialog')) observer.observe(dialog, {attributes:true, attributeFilter:['open']});
  sync();
})();
