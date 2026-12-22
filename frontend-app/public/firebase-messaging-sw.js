/* Background Web Push Service Worker for Fire Detector v2 */

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = {
      notification: { title: "Cảnh báo hệ thống", body: event.data.text() },
    };
  }

  const notification = payload.notification || {};
  const data = payload.data || {};
  const title = notification.title || data.title || "Fire Detector v2";
  const body = notification.body || data.body || "Có cập nhật cảnh báo mới.";
  const url = data.url || "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192x192.png",
      badge: "/icon-192x192.png",
      data: { url },
      tag: data.incident_id ? `incident-${data.incident_id}` : "fire-alert",
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || "/";
  const absoluteUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if ("focus" in client) {
          try {
            if ("navigate" in client) {
              await client.navigate(absoluteUrl);
            }
            return await client.focus();
          } catch {
            // Fallback sang openWindow nếu iOS standalone PWA chặn navigate trên client hiện tại
          }
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteUrl);
      }
      return undefined;
    })(),
  );
});
