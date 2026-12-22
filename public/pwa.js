'use strict';
/* Offline support and the Install button on the start screen. */
{
  const button = document.getElementById('install'), tip = document.getElementById('installtip');
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let offer = null;

  // Chrome, Edge and Samsung Internet hand over their own install prompt.
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; button.hidden = false; });
  addEventListener('appinstalled', () => { offer = null; button.hidden = tip.hidden = true; });
  // iPhone and iPad have no prompt, so show the steps instead.
  if (apple && !installed) button.hidden = false;

  button.onclick = async () => {
    if (offer) { const o = offer; offer = null; button.hidden = true; o.prompt(); await o.userChoice; }
    else { tip.hidden = !tip.hidden; button.setAttribute('aria-expanded', !tip.hidden); }
  };
}
