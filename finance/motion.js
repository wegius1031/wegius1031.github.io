/* Scenic media and navigation respond only to presentation state. */
(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const scenes = {day:'./assets/horizon-day.mp4',night:'./assets/horizon-night.mp4'};
  const preference = 'weekly-wallet:scenic-motion';
  let paused = false;
  try { paused = localStorage.getItem(preference) === 'paused'; } catch { /* Optional preference. */ }
  const players = new Map();
  const failed = new WeakMap();
  const nearby = new Map();
  const toggleButtons = [...document.querySelectorAll('[data-motion-toggle]')];
  const active = () => !paused && !reduced.matches;
  const layers = [...document.querySelectorAll('.scenic-layer')];
  const wallet = document.getElementById('wallet-root');
  const content = document.getElementById('content');
  const revealedSections = new Set();
  let periodKey = '';
  let reportObserver;

  function retainPoster(layer,player) {
    layer.classList.remove('playing');
    if (player) player.pause();
  }
  function syncLayer(layer) {
    let player = players.get(layer);
    const sky = root.dataset.sky;
    const visible = nearby.get(layer) !== false && !layer.closest('[hidden],.is-compact') && !document.hidden && !document.querySelector('dialog[open]');
    if (!visible || !active() || connection?.saveData || !scenes[sky] || failed.get(layer) === sky) {
      retainPoster(layer,player);
      return;
    }
    if (!player) {
      player = document.createElement('video');
      player.className = 'scene-film';
      player.muted = true;
      player.defaultMuted = true;
      player.playsInline = true;
      player.loop = true;
      player.tabIndex = -1;
      player.setAttribute('aria-hidden','true');
      player.setAttribute('disablepictureinpicture','');
      player.addEventListener('playing',() => {
        if (!player.paused && active() && !document.hidden && nearby.get(layer) !== false &&
            !layer.closest('[hidden],.is-compact') && !document.querySelector('dialog[open]')) {
          layer.classList.add('playing');
        }
      });
      player.addEventListener('error',() => {
        failed.set(layer,player.dataset.sky);
        retainPoster(layer,player);
      });
      layer.append(player);
      players.set(layer,player);
    }
    if (player.dataset.sky !== sky) {
      layer.classList.remove('playing');
      player.dataset.sky = sky;
      player.src = scenes[sky];
    }
    if (player.paused) player.play()?.catch(() => layer.classList.remove('playing'));
  }
  function sync() {
    const hours = new Date().getHours();
    root.dataset.sky = hours >= 8 && hours < 20 ? 'day' : 'night';
    root.dataset.motion = active() ? 'on' : 'off';
    for (const button of toggleButtons) {
      button.disabled = reduced.matches;
      const label = reduced.matches ? '已减少动效' : paused ? '开启动效' : '暂停动效';
      const icon = button.querySelector('.motion-symbol');
      if (icon) icon.textContent = active() ? 'Ⅱ' : '▷';
      button.querySelector('[data-motion-label]').textContent = label;
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed',String(!active()));
    }
    layers.forEach(syncLayer);
  }
  for (const button of toggleButtons) button.addEventListener('click',() => {
    paused = !paused;
    try { localStorage.setItem(preference,paused?'paused':'on'); } catch { /* Optional preference. */ }
    sync();
  });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        nearby.set(entry.target,entry.isIntersecting);
        syncLayer(entry.target);
      }
    });
    for (const layer of layers) {
      nearby.set(layer,false);
      observer.observe(layer);
    }
  }
  function syncHeader() {
    root.classList.toggle('scrolled',window.scrollY > 40);
  }
  const stateObserver = new MutationObserver(sync);
  if (wallet) stateObserver.observe(wallet,{attributes:true,attributeFilter:['hidden','data-view']});
  for (const node of document.querySelectorAll('#auth-panel,dialog')) stateObserver.observe(node,{attributes:true,attributeFilter:['hidden','open']});
  window.addEventListener('scroll',syncHeader,{passive:true});
  window.addEventListener('pageshow',sync);
  document.addEventListener('visibilitychange',sync);
  reduced.addEventListener('change',sync);
  connection?.addEventListener?.('change',sync);
  if (content && 'IntersectionObserver' in window) {
    reportObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const section = entry.target;
        const key = section.dataset.revealKey;
        if (!revealedSections.has(key) && active()) {
          section.classList.add('section-enter');
          const curve = section.querySelector('.chart .expense-line');
          if (curve) {
            curve.setAttribute('pathLength','1');
            curve.classList.add('trace-enter');
          }
        }
        revealedSections.add(key);
        reportObserver.unobserve(section);
      }
    },{threshold:0});
    function observeSections() {
      const key = wallet.dataset.view + ':' + (document.getElementById('date-label')?.textContent || '');
      if (key !== periodKey) {
        revealedSections.clear();
        periodKey = key;
      }
      reportObserver.disconnect();
      [...content.querySelectorAll('.module')].forEach((section,index) => {
        section.dataset.revealKey = key + ':' + index;
        if (!revealedSections.has(section.dataset.revealKey)) reportObserver.observe(section);
      });
    }
    new MutationObserver(observeSections).observe(content,{childList:true});
    observeSections();
  }
  // Re-evaluate the day/night transition for a ledger left open across the hour.
  window.setInterval(() => { if (!document.hidden) sync(); },60000);
  syncHeader();
  sync();
})();
