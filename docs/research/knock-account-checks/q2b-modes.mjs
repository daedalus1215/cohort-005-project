// Q2 follow-up (no new messages): the feed with no mode, mode=compact and mode=rich,
// and the server-rendered content of each message again.
//
// Run: node --env-file=<.env> q2b-modes.mjs
import { knockApi, feedAsBrowser, log } from "./lib.mjs";

const USER = "wayfinder-probe-q2";
for (const query of [{}, { mode: "compact" }, { mode: "rich" }]) {
  const f = await feedAsBrowser(USER, query);
  log({ query, items: f.body?.entries?.map((e) => ({ id: e.id, data: e.data, actors: e.actors?.length })) });
}
const f = await feedAsBrowser(USER);
for (const e of f.body?.entries ?? []) {
  const c = await knockApi("GET", `/v1/messages/${e.id}/content`);
  log({ id: e.id, kind: e.data?.kind, contentStatus: c.status, rendered: c.body?.data?.blocks?.[0]?.rendered });
}
