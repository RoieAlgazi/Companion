// Only notifications. There is no fetch handler and nothing is cached, so every update of the app shows up as usual.
var last = null; // the last tapped notification, for a window that was still loading when it was tapped
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data.json(); } catch (x) { /* a notification must always be shown */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Orion', {
    body: d.body || '', tag: d.tag, lang: 'he', dir: 'rtl', icon: 'icon-venus-white.png', data: { go: d.go, date: d.date }
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var d = e.notification.data || {}, page = new URL('companion.html', self.registration.scope).href;
  last = { orion: 'go', go: d.go || 'home', date: d.date || '', at: Date.now() };
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (all) {
    var w = all.filter(function (c) { return c.url.split(/[?#]/)[0] === page; })[0];
    if (!w) return self.clients.openWindow(page + '#go=' + last.go + (last.date ? '&date=' + last.date : ''));
    w.postMessage(last);
    return w.focus();
  }));
});
self.addEventListener('message', function (e) {
  if (e.data === 'go?' && last && Date.now() - last.at < 60000 && e.source) e.source.postMessage(last);
  if (e.data === 'gone') last = null;
});
