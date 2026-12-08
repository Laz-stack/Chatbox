// What the phone does for Chatbox:
// - keeps the screen awake while a reply is being written and while voice mode is on;
// - says "<name> replied" when a reply lands while you're in another app;
// - knows when the Chatbox Android app is installed, so card sites can open in its own browser
//   (which sends every Download straight to the import review).
import { S } from './store.js';

const APP = 'io.github.lazstack.chatbox';
const APP_KEY = 'chatbox-apk';
try {
  // The Android app opens Chatbox at ?source=twa; Chrome shares storage with it, so remember it.
  if (new URLSearchParams(location.search).get('source') === 'twa' || document.referrer.startsWith(`android-app://${APP}`)) localStorage.setItem(APP_KEY, String(Date.now()));
} catch {}
export const hasApp = () => {
  try {
    return !!localStorage.getItem(APP_KEY);
  } catch {
    return false;
  }
};
// Opens a page in the app's card browser; without the app, the page opens as usual.
export const browseLink = (url) => `intent://browse?url=${encodeURIComponent(url)}#Intent;scheme=chatbox;package=${APP};S.browser_fallback_url=${encodeURIComponent(url)};end`;

// ---------- keep the screen on ----------
const holds = new Set();
let lock = null;
let asking = false;
async function syncLock() {
  const want = holds.size > 0 && S.settings.keepAwake !== false && document.visibilityState === 'visible';
  if (want && !lock && !asking && 'wakeLock' in navigator) {
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => (lock = null));
    } catch {}
    asking = false;
    if (!(holds.size > 0 && S.settings.keepAwake !== false)) syncLock();
  } else if (!want && lock) {
    const l = lock;
    lock = null;
    l.release().catch(() => {});
  }
}
// stayAwake('reply', true) while something needs the screen; false when it's done.
export function stayAwake(key, on) {
  if (on) holds.add(key);
  else holds.delete(key);
  syncLock();
}
export const refreshAwake = () => syncLock();
document.addEventListener('visibilitychange', syncLock);

// ---------- reply notifications ----------
export const canNotify = () => 'Notification' in window && 'serviceWorker' in navigator;
export async function askNotify() {
  if (!canNotify()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}
// The text stays out of the notification: it can show on the lock screen.
export async function replyReady(chat, name) {
  if (!S.settings.notifyReplies || document.visibilityState === 'visible' || !canNotify() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.showNotification(`${name || 'Your character'} replied`, {
      body: 'Tap to read it.',
      tag: `reply-${chat.id}`,
      renotify: true,
      icon: new URL('icons/icon-192.png', location.href).href,
      data: { hash: `#/chat/${encodeURIComponent(chat.id)}` },
    });
  } catch {}
}
// A tapped notification: the service worker tells an open Chatbox which chat to show.
if ('serviceWorker' in navigator)
  navigator.serviceWorker.addEventListener('message', (e) => {
    const h = e.data?.type === 'open' && String(e.data.hash || '');
    if (h && /^#\/chat\/[^/]+$/.test(h) && location.hash !== h) location.hash = h;
  });
