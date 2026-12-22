/**
 * « Vidéo terminée » : une notification sur le téléphone.
 *
 * La vidéo est fabriquée sur l'appareil, par la page du studio (rien ne tourne
 * sur un serveur) : c'est donc la page elle-même qui sait quand la vidéo est
 * prête, et qui fait afficher la notification par le service worker (``sw.js``).
 * Elle s'affiche quand le studio est en arrière-plan ou l'écran verrouillé
 * pendant le rendu. Si l'application est complètement fermée, le rendu s'arrête
 * avec elle (il reprendra à la réouverture) : il n'y a alors rien à annoncer.
 *
 * iPhone / iPad (iOS 16.4 et plus) : les notifications n'existent que pour une
 * application posée sur l'écran d'accueil (Safari → Partager → « Sur l'écran
 * d'accueil »), et l'autorisation ne se demande qu'après un toucher.
 */
const PREF = 'sanctimaps-studio.notifications';

export const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

let registration = null;

/** Enregistre le service worker (au chargement, sans rien demander). */
export async function registerWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register('sw.js', { scope: './' });
    registration.update?.().catch(() => {});
  } catch { registration = null; }
  return registration;
}

/** Où en sont les notifications sur cet appareil. */
export function notifyState() {
  const api = typeof Notification !== 'undefined' && 'serviceWorker' in navigator;
  if (IOS && !standalone()) return { ok: false, reason: 'install' };
  if (!api) return { ok: false, reason: 'unsupported' };
  if (Notification.permission === 'denied') return { ok: false, reason: 'denied' };
  return { ok: Notification.permission === 'granted' && wanted(), permission: Notification.permission, reason: '' };
}

export function wanted() { try { return localStorage.getItem(PREF) === 'oui'; } catch { return false; } }
function setWanted(v) { try { localStorage.setItem(PREF, v ? 'oui' : 'non'); } catch { /* sans stockage */ } }

/** Activer : à appeler dans un toucher (iOS refuse sinon). Renvoie l'état final. */
export async function enableNotifications() {
  const st = notifyState();
  if (st.reason === 'install' || st.reason === 'unsupported' || st.reason === 'denied') return st;
  let permission = Notification.permission;
  if (permission === 'default') permission = await Notification.requestPermission();
  setWanted(permission === 'granted');
  if (permission === 'granted') await show('🔔 Notifications activées', 'Le studio vous préviendra quand une vidéo sera terminée.', './', 'studio-test');
  return notifyState();
}

export function disableNotifications() { setWanted(false); }

/** Affiche une notification (si activée). ``url`` : la page à ouvrir au toucher. */
export async function notify(title, body, url = './', tag = 'studio') {
  if (!notifyState().ok) return false;
  return show(title, body, url, tag);
}

async function show(title, body, url, tag) {
  try {
    const reg = registration || await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 3000, null))]);
    if (reg?.showNotification) {
      await reg.showNotification(title, { body, tag, icon: 'studio/icons/icon-192.png', badge: 'studio/icons/icon-192.png', data: { url } });
      return true;
    }
    const n = new Notification(title, { body, tag, icon: 'studio/icons/icon-192.png' });
    n.onclick = () => { window.focus(); location.href = url; };
    return true;
  } catch { return false; }
}
