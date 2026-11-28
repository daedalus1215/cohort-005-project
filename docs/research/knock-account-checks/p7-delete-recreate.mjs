// Side check for #8 (no new messages): delete a user that has feed messages, then identify the
// same id again. Do the old Notifications come back for whoever now holds that id?
//
// Run: node --env-file=<.env> p7-delete-recreate.mjs
import { knockApi, feedAsBrowser, log } from "./lib.mjs";

const USER = "wayfinder-probe-q3";
const count = async (label) => {
  const f = await feedAsBrowser(USER);
  log({ label, feedStatus: f.status, entries: f.body?.entries?.length, meta: f.body?.meta });
  return f.body?.entries ?? [];
};
const before = await count("before delete");
const ids = before.map((e) => e.id);
await knockApi("DELETE", `/v1/users/${USER}`);
await count("after delete");
for (const id of ids) {
  const m = await knockApi("GET", `/v1/messages/${id}`);
  log({ message: id, statusAfterUserDelete: m.status, recipient: m.body?.recipient, read_at: m.body?.read_at });
}
await knockApi("PUT", `/v1/users/${USER}`, { body: { name: "Recreated" } });
const again = await count("after re-identify with the same id");
log({ oldItemsBack: again.filter((e) => ids.includes(e.id)).length, of: ids.length });
await knockApi("DELETE", `/v1/users/${USER}`);
