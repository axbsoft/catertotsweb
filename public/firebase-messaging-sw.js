/* FCM background service worker. Required for web push: receives messages when the
   app/tab isn't focused and shows the notification, and routes clicks back into the
   app. Uses the compat builds (the modular SDK can't run in a classic SW). */
importScripts('https://www.gstatic.com/firebasejs/11.1.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.1.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyDwtAez-imCmtUqxuTymj_x45c9ac1ZTdM',
  authDomain: 'cater-tots.firebaseapp.com',
  projectId: 'cater-tots',
  storageBucket: 'cater-tots.firebasestorage.app',
  messagingSenderId: '65270929380',
  appId: '1:65270929380:web:5f3e66eb931284011359f1',
});

const messaging = firebase.messaging();

// Background messages (data-only or when the browser doesn't auto-display).
messaging.onBackgroundMessage((payload) => {
  const n = payload.notification || {};
  const title = n.title || 'CaterTots';
  self.registration.showNotification(title, {
    body: n.body || '',
    icon: (payload.data && payload.data.icon) || '/icon-192.png',
    badge: '/icon-192.png',
    data: { link: (payload.data && payload.data.link) || '/' },
  });
});

// Focus an existing tab (or open one) when a notification is clicked.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  const target = link.startsWith('http') ? link : '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const c of wins) { if ('focus' in c) return c.focus(); }
      if (clients.openWindow) return clients.openWindow(target);
    })
  );
});
