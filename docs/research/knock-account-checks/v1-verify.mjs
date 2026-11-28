// Verify the setup fix: snapshot the environment, then send ONE trigger of wayfinder-probe.
// Stops (exit 2) if the trigger is not 2xx.
//
// Run: node --env-file=<.env> v1-verify.mjs
import { knockApi, feedAsBrowser, trigger, log, waitFor } from "./lib.mjs";

const USER = "wayfinder-probe-verify";

const msgs = await knockApi("GET", "/v1/messages", { query: { page_size: "50" } });
const users = await knockApi("GET", "/v1/users", { query: { page_size: "50" } });
log({
  before: {
    messagesTotal: msgs.body?.page_info?.total_count,
    messages: (msgs.body?.items ?? []).map((m) => ({
      inserted_at: m.inserted_at,
      source: m.source?.key,
      recipient: m.recipient,
      status: m.status,
      engagement_statuses: m.engagement_statuses,
    })),
    usersTotal: users.body?.page_info?.total_count,
    userIds: (users.body?.entries ?? []).map((u) => u.id),
  },
});

const r = await trigger([{ id: USER, name: "Wayfinder probe verify" }], { text: "verify" });
log({ triggerStatus: r.status, response: r.body });
if (r.status < 200 || r.status >= 300) {
  log("STOP: trigger not 2xx");
  process.exit(2);
}

const entries = await waitFor(
  async () => {
    const f = await feedAsBrowser(USER);
    return f.body?.entries?.length ? f.body.entries : null;
  },
  { timeout: 60_000, label: "verify message in feed" },
);
const e = entries[0];
log({
  feedItem: {
    id: e.id,
    source: e.source?.key,
    blocks: e.blocks,
    data: e.data,
    inserted_at: e.inserted_at,
    seen_at: e.seen_at,
    read_at: e.read_at,
    interacted_at: e.interacted_at,
    archived_at: e.archived_at,
  },
});
