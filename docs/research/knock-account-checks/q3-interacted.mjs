// Q3: does marking a message interacted from the server also set read_at?
// Two messages, two server-side paths, both with the secret key:
//   a) @knocklabs/node messages.markAsInteracted (PUT /v1/messages/:id/interacted)
//   b) POST /v1/messages/batch/interacted
// The browser path (Knock's NotificationCell click, public key) is covered by q2c-browser.mjs.
// Every engagement timestamp is read before and after, from the message (secret key) and
// from the feed (public key), plus the feed's badge counts.
//
// Run: node --env-file=<.env> q3-interacted.mjs
import { knockApi, feedAsBrowser, trigger, log, nodeClient, sleep, waitFor } from "./lib.mjs";

const USER = "wayfinder-probe-q3";
const labels = ["Q3 a node-sdk single", "Q3 b rest batch"];

for (const text of labels) {
  const r = await trigger([{ id: USER, name: "Wayfinder probe Q3" }], { text });
  log({ text, triggerStatus: r.status, response: r.body });
  if (r.status !== 200) {
    log("BLOCKED: trigger failed, nothing to mark");
    process.exit(2);
  }
}

const items = await waitFor(
  async () => {
    const f = await feedAsBrowser(USER);
    return (f.body?.entries?.length ?? 0) >= labels.length ? f.body.entries : null;
  },
  { timeout: 60_000, label: "feed items" },
);
const idFor = (text) => items.find((i) => i.data?.text === text).id;
const pick = (m) => ({
  seen_at: m?.seen_at ?? null,
  read_at: m?.read_at ?? null,
  interacted_at: m?.interacted_at ?? null,
  archived_at: m?.archived_at ?? null,
  link_clicked_at: m?.link_clicked_at ?? null,
  clicked_at: m?.clicked_at ?? null,
  engagement_statuses: m?.engagement_statuses,
});
const knock = nodeClient();
const feedItem = async (id) => (await feedAsBrowser(USER)).body?.entries?.find((e) => e.id === id);
const meta = async () => (await feedAsBrowser(USER)).body?.meta;

const a = idFor(labels[0]);
const b = idFor(labels[1]);
log({
  before: {
    meta: await meta(),
    a: { message: pick(await knock.messages.get(a)), feedItem: pick(await feedItem(a)) },
    b: { message: pick(await knock.messages.get(b)), feedItem: pick(await feedItem(b)) },
  },
});

// a) Node SDK, single message
const aResp = await knock.messages.markAsInteracted(a, { metadata: { via: "node-sdk" } });
await sleep(1_500);
log({
  path: "a: knock.messages.markAsInteracted (PUT /v1/messages/:id/interacted, secret key)",
  response: pick(aResp),
  after: { message: pick(await knock.messages.get(a)), feedItem: pick(await feedItem(a)) },
  meta: await meta(),
});

// b) REST batch with the secret key
const bResp = await knockApi("POST", "/v1/messages/batch/interacted", { body: { message_ids: [b] } });
await sleep(1_500);
log({
  path: "b: POST /v1/messages/batch/interacted (secret key)",
  response: (bResp.body ?? []).map(pick),
  after: { message: pick(await knock.messages.get(b)), feedItem: pick(await feedItem(b)) },
  meta: await meta(),
});
