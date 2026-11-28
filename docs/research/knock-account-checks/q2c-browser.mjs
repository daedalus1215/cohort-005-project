// Q2 follow-up (no new messages): render the Q2 user's feed with Knock's prebuilt
// NotificationFeed (NotificationCell uses dangerouslySetInnerHTML) and record whether the
// injected markup runs. window.alert is replaced before load so any alert() is recorded.
// Then click the javascript: link in the Markdown message's cell.
//
// Run: node --env-file=<.env> q2c-browser.mjs   (needs page/bundle.js, see lib.mjs)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { PK, CHANNEL, knockApi, log, nodeClient, sleep } from "./lib.mjs";

const USER = "wayfinder-probe-q2";
const PAGE_DIR = new URL("./page/", import.meta.url);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = http.createServer(async (req, res) => {
  const name = req.url === "/" ? "index.html" : req.url.slice(1);
  try {
    const body = await readFile(new URL(name, PAGE_DIR));
    res.writeHead(200, { "content-type": types[name.slice(name.lastIndexOf("."))] ?? "text/plain" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const browser = await chromium.launch({ executablePath: "/usr/local/bin/chromium", headless: true });
const page = await (await browser.newContext()).newPage();
await page.addInitScript((cfg) => {
  window.__KNOCK__ = cfg;
  window.__alerts = [];
  window.alert = (x) => window.__alerts.push(String(x));
}, { pk: PK, channel: CHANNEL, userId: USER });
page.on("pageerror", (e) => log({ pageerror: e.message.slice(0, 160) }));
await page.goto(`http://127.0.0.1:${server.address().port}`);
await page.waitForSelector("#prebuilt .rnf-notification-cell", { timeout: 20_000 });
await sleep(2_000);

const dom = await page.evaluate(() =>
  [...document.querySelectorAll("#prebuilt .rnf-notification-cell")].map((cell) => {
    const body = cell.querySelector(".rnf-notification-cell__body") ?? cell;
    return {
      innerHTML: body.innerHTML.slice(0, 400),
      scriptTags: body.querySelectorAll("script").length,
      imgOnerror: [...body.querySelectorAll("img")].map((i) => i.getAttribute("onerror")),
      jsLinks: [...body.querySelectorAll('a[href^="javascript:"]')].map((a) => a.getAttribute("href")),
    };
  }),
);
log({ cells: dom, alertsAfterRender: await page.evaluate(() => window.__alerts) });

// Click the javascript: link (this also clicks the cell, so Knock marks the message interacted).
const link = page.locator('#prebuilt .rnf-notification-cell a[href^="javascript:"]').first();
const markdownId = (await knockApi("GET", `/v1/users/${USER}/feeds/${CHANNEL}`, { key: "public" })).body.entries.find(
  (e) => e.data?.kind === "markdown",
).id;
const knock = nodeClient();
const before = await knock.messages.get(markdownId);
await link.click();
await sleep(3_000);
const after = await knock.messages.get(markdownId);
const pick = (m) => ({
  seen_at: m.seen_at, read_at: m.read_at, interacted_at: m.interacted_at, archived_at: m.archived_at,
  link_clicked_at: m.link_clicked_at, clicked_at: m.clicked_at, engagement_statuses: m.engagement_statuses,
});
log({
  alertsAfterClick: await page.evaluate(() => window.__alerts),
  url: page.url().replace(/:\d+/, ":<port>"),
  markdownMessageBeforeClick: pick(before),
  markdownMessageAfterClick: pick(after),
});
await browser.close();
server.close();
