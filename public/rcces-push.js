self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("RCCES", {
      body: event.data?.json().body,
      icon: "/icon-192.png",
      tag: "rcces-daily",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/portal"));
});
