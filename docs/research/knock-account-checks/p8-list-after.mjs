// Does GET /v1/messages still list messages whose recipient has been deleted?
// (All wayfinder-probe-* users are deleted by now.) Prints counts by recipient kind only.
//
// Run: node --env-file=<.env> p8-list-after.mjs
import { knockApi, log } from "./lib.mjs";

const items = [];
let after;
do {
  const page = await knockApi("GET", "/v1/messages", { query: { page_size: "50", ...(after ? { after } : {}) } });
  items.push(...(page.body?.items ?? []));
  after = page.body?.page_info?.after;
} while (after);
const probe = items.filter((m) => String(m.recipient).startsWith("wayfinder-probe-"));
log({
  total: items.length,
  toDeletedProbeUsers: probe.length,
  probeRecipients: [...new Set(probe.map((m) => m.recipient))],
  others: items.length - probe.length,
  oldestInsertedAt: items.map((m) => m.inserted_at).sort()[0],
});
