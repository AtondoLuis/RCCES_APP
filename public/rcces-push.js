const noticeIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { /* Use the daily summary fallback. */ }
  const noticeId = typeof payload.noticeId === "string" && noticeIdPattern.test(payload.noticeId)
    ? payload.noticeId : null;
  event.waitUntil(self.registration.showNotification(
    noticeId && typeof payload.title === "string" ? payload.title : "RCCES",
    {
      body: typeof payload.body === "string" ? payload.body : "Revisa tus novedades en Mi portal.",
      icon: "/icon-192.png",
      tag: noticeId ? "rcces-notice-" + noticeId : "rcces-daily",
      data: { noticeId },
    },
  ));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data?.noticeId;
  const target = typeof id === "string" && noticeIdPattern.test(id)
    ? "/portal?aviso=" + encodeURIComponent(id) : "/portal#avisos";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try {
        const opened = await client.navigate(target);
        if (opened) return opened.focus();
      } catch { /* Try opening a new window. */ }
    }
    return self.clients.openWindow(target);
  })());
});
