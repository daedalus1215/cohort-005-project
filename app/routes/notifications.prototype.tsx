// PROTOTYPE — throwaway. Variant C of the notification feed prototype
// (issue #7): the feed as its own page. Reads the in-memory feed held by the
// app layout, so it works under any ?variant=.

import { NotificationsPageC } from "~/components/notification-feed.prototype";

export function meta() {
  return [{ title: "Notifications — Cadence (prototype)" }];
}

export default function NotificationsPrototype() {
  return <NotificationsPageC />;
}
