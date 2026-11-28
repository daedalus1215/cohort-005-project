# Does Knock behave as its source suggests when tried against our account?

Research for [#13](https://github.com/daedalus1215/cohort-005-project/issues/13), a child of the map [#1](https://github.com/daedalus1215/cohort-005-project/issues/1) "In-app Notifications in Cadence". Run on 2026-11-28 against the Knock account from [#5](https://github.com/daedalus1215/cohort-005-project/issues/5), using the keys in Cadence's `.env`. The baseline is the earlier research, which read Knock's docs and source but ran nothing: [How Knock delivers in-app Notifications](https://github.com/daedalus1215/cohort-005-project/blob/research/knock-in-app-delivery/docs/research/knock-in-app-delivery.md) ("delivery note") and [What Knock gives us to draw the feed in React](https://github.com/daedalus1215/cohort-005-project/blob/research/knock-react-feed-ui/docs/research/knock-react-feed-ui.md) ("UI note").

The checks ran in two rounds:
- **Round 1**, about 14:00–14:30 UTC. The keys then in `.env` couldn't trigger `wayfinder-probe`, so only checks that need no message ran.
- **Round 2**, 18:14–18:21 UTC, after the setup wizard was re-run. Triggers worked, and the blocked checks ran.

[§0](#0-the-environment-and-the-two-rounds) records what happened between them.

Each answer is marked:
- **observed**: I ran it against the account. The exact call and what came back are given.
- **read**: from docs or source, with a link.
- **not settled**: neither settles it. The note says what would.

The probe scripts and their raw output are in [`knock-account-checks/`](knock-account-checks/). The output redacts keys, the feed channel id and the ids of Knock users that weren't probes.

## Answer first

1. **Hidden tab: catch-up waits for the next Notification.** *Observed.*
   - The socket closes 30.1 s after the tab is hidden. It reopens and rejoins as soon as the tab is visible again.
   - A Notification sent while the socket was closed did **not** appear when the tab came back. There was no feed fetch, the rejoin reply was empty, and Knock pushed no `new-message`. The badge stayed one short for the full 30 s watched.
   - It appeared, without a reload, only when the next Notification arrived. That `new-message` made the client fetch every item newer than its head (`?before=<head cursor>`), which brought in the missed one too.

   See [§1](#1-a-hidden-tab-and-notifications-that-arrive-meanwhile).
2. **Trigger data is not HTML-escaped.** *Observed.*
   - `data.text` lands in the `body` block's `rendered` HTML verbatim: `<script>`, `<img onerror>`, `<b>`, a bare `&` and both kinds of quote.
   - Markdown syntax in the data is interpreted too, so `[js](javascript:alert(3))` becomes `<a href="javascript:alert(3)">`.
   - In Knock's prebuilt `NotificationCell`, the `<img onerror>` handler ran on render and the `javascript:` link ran on click. The `<script>` tag was inserted but didn't run.

   See [§2](#2-is-trigger-data-html-escaped-in-the-rendered-body).
3. **Marking interacted from the server sets `read_at`.** *Observed.*
   - Both server paths set `read_at` 10 ms before `interacted_at`: `@knocklabs/node` `messages.markAsInteracted` (`PUT /v1/messages/{id}/interacted`), and `POST /v1/messages/batch/interacted` with the secret key.
   - `engagement_statuses` became `["read","interacted"]` and `unread_count` dropped by one.
   - `seen_at` stayed `null` and `unseen_count` didn't change.
   - A click in Knock's own `NotificationCell` (public key) did the same.
   - The OpenAPI example response, which shows `read_at: null`, is wrong.

   See [§3](#3-does-marking-a-message-interacted-from-the-server-also-set-read_at).
4. **"Powered by Knock" comes from the prebuilt feed only.** *Observed, read, and partly not settled.*
   - **Observed:** only the prebuilt `NotificationFeed` renders the footer, because `GET …/feeds/{channel}/settings` returns `branding_required: true` on this account. A headless list on the same feed client renders none, and nothing in the API enforces one.
   - **Read:** Knock's Terms of Service have no attribution clause. The pricing page lists "Remove Knock branding: No" for Free but doesn't say what it covers.
   - **Not settled:** whether Knock *expects* the footer in a headless UI. Only Knock can answer that.

   See [§4](#4-does-the-free-plans-powered-by-knock-footer-apply-to-a-headless-ui).
5. **Server-rendering `KnockProvider` sends the `PUT`.** *Observed: yes.*
   - `renderToString` in Node sent `PUT /v1/users/{id}` with the public key once per render (3 renders gave 3 PUTs), and the user was created in Knock.
   - `user={{ id }}` alone still sends `PUT` with `{}` and creates an empty user.
   - `enabled={false}`, `identificationStrategy="skip"` and the deprecated `userId="…"` send nothing.

   See [§5](#5-does-server-rendering-knockprovider-send-put-v1usersid-from-node).

Also from these runs:
- **Enhanced security mode is off** in the environments both rounds reached. *Observed:* the public key with no user token read feeds and users, created users, and marked a message interacted.
- **Messages sent:** 0 in round 1 (every trigger was rejected) and 8 in round 2 (1 to verify the setup, 3 for Q1, 2 for Q2, 2 for Q3).

## Setup

| | Version |
| --- | --- |
| `@knocklabs/node` | 1.41.1 |
| `@knocklabs/client` | 0.23.1 |
| `@knocklabs/react` | 0.15.1 (with `@knocklabs/react-core` 0.17.1, `phoenix` 1.8.9) |
| `react`, `react-dom` | 19.2.8 |
| `playwright-core` | 1.65.1, driving Chromium 158.0.8127.36 (Arch Linux ARM, aarch64), headless |
| `esbuild` | 0.28.2, to bundle the test page |
| Node | v26.13.1 |

Everything was installed in a scratch directory, not in Cadence's `package.json`. The installed `@knocklabs/client` and `react-core` source files cited below are byte-identical to `knocklabs/javascript` at [`f24c79f`](https://github.com/knocklabs/javascript/tree/f24c79feebed3d817d7145c379ff3c8fd5ee8cae), the commit the UI note read. I checked by fetching each file at that commit and comparing.

Each probe runs as `node --env-file=<Cadence's .env> <probe>.mjs`. The keys are loaded into that process only.

**The workflow as it renders.** The feed item shows that `wayfinder-probe`'s in-app step has two blocks (`output/out-v1.txt`):
- a Markdown `body` whose content is `Hey **Probe: {{ data.text }} 👋 - there's a new activity in your workspace.**`
- an empty `action_url` text block

So `data.text` sits inside a bold span, not alone, which matters for the Markdown results in §2.

## 0. The environment and the two rounds

**Round 1: the keys reached an environment without the workflow.** Scripts `p0-baseline.mjs`, `p0b-env.mjs`, `p0c-env.mjs`, `p0d-env.mjs` and `p0e-same-env.mjs`; output in `output/out-p0*.txt`.

| Call | Result |
| --- | --- |
| `POST /v1/workflows/wayfinder-probe/trigger` (secret key) | `404 {"code":"workflow_missing","message":"The workflow you specified was not found in this environment. Make sure you commit the workflow before trying to invoke it…"}` |
| Same with `wayfinder_probe`, `wayfinderprobe`, `Wayfinder-Probe`, `wayfinder-probe-1` | `404 workflow_missing` each |
| `GET /v1/messages`, `GET /v1/users`, `GET /v1/tenants` (secret), before any probe | `200`, `total_count: 0` each |
| `GET /v1/users/{probe}/feeds/{KNOCK_FEED_CHANNEL_ID}` (public) | `200`, so the channel id was valid |
| `PUT /v1/users/wayfinder-probe-envcheck` (secret), then `GET` it (public) | `200` then `200`: both keys belonged to one environment |

No response header or endpoint names the environment a key belongs to; `GET /v1/whoami` is `404`.

**Round 2: verified before rerunning** (`v1-verify.mjs`, `output/out-v1.txt`). After the user re-ran the setup wizard, the environment the `.env` keys reach listed things round 1 hadn't seen:
- **4 messages** from `wayfinder-probe`. Three were inserted at 13:35, 13:37 and 13:44 UTC, which is *before* round 1's empty listing. The fourth was at 18:13 UTC.
- **2 users** that aren't probe users.

Then one trigger of `wayfinder-probe` to `wayfinder-probe-verify` returned `200 {"workflow_run_id":"216b86f7-…"}`. The item was in that user's feed (public key) within seconds.

This is a hint that `.env` now reaches a different environment than in round 1, but it isn't proof. Round 2 also showed that `GET /v1/messages` leaves out messages whose recipient has been deleted (see [Other things the probes showed](#other-things-the-probes-showed)). So round 1's empty listing could also be explained by those recipients being deleted at the time. I haven't tried to tell which environment it is.

## 1. A hidden tab, and Notifications that arrive meanwhile

**How the tab was hidden.** First I tried a real background tab, in two ways: a second tab brought to the front with Playwright, and a second tab in the same window activated over CDP (`Target.createTarget` with `newWindow: false`, then `Target.activateTarget`). I also tried minimising the window over CDP (`Browser.setWindowBounds` with `windowState: "minimized"`). I tried each one in the system Chromium 158 and in Playwright's cached Chromium 151, both headless. In every case `document.visibilityState` stayed `"visible"` and no `visibilitychange` fired (`vis-test.mjs`, `vis-test2.mjs`). There's no X server or Xvfb here to run headful.

So the page overrides `document.hidden` and `document.visibilityState` with getters, then dispatches `visibilitychange`. Knock's `PageVisibilityManager` reads only `document.hidden` and listens for that event ([`pageVisibility.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/pageVisibility.ts)).
- **What it shows:** the socket was watched through CDP `Network.webSocket*` events, so what Knock's client and server do to the real connection is observed. Only the hiding is simulated.
- **What it can't show:** Chrome's timer throttling in real background tabs, which could make the 30 s timer fire later; tab freezing or discarding under Memory Saver, which would stop the page's JS entirely; and OS sleep.

**The page** (`page/page.jsx`, driven by `q1-hidden-tab.mjs`) renders:
- `KnockProvider` with `user={{ id: "wayfinder-probe-q1", name }}`, wrapping `KnockFeedProvider`
- Knock's prebuilt `NotificationFeed`
- a headless list from `useKnockFeed().useFeedStore`

It's served from `http://127.0.0.1`. The public key reaches the page at runtime through `page.addInitScript`, so it's never in a file.

**Round 2 timeline** (`output/out-q1-run2.txt`; seconds from start). Round 1 (`output/out-q1-run1.txt`) showed the same socket lifecycle, with the triggers rejected.

| t | Event |
| --- | --- |
| 0.3 | `PUT /v1/users/wayfinder-probe-q1` (inline identify from the browser), `POST /v1/sockets/connect`, `GET …/feeds/{channel}/settings`, `GET …/feeds/{channel}?archived=exclude&mode=compact&status=all` |
| 0.7–0.9 | websocket to `api.knock.app/ws/v1/websocket`, `101`; sent `phx_join` on `feeds:{channel}:wayfinder-probe-q1` with `{"client_…":{"archived":"exclude","mode":"compact"}}`; reply `{"status":"ok","response":{}}` |
| 3.6 | **M1** triggered while visible → `200` |
| 4.2 | received `new-message` with `metadata {"total_count":0,"unread_count":0,"unseen_count":0}`; the client fetched `GET …/feeds/{channel}?archived=exclude&mode=compact` |
| 4.7 | M1 in the store; counts 1 / 1 / 1. Tab hidden. |
| 34.7 | **websocket closed, 30.1 s after hiding** |
| 35.4 | **M2** triggered while hidden and disconnected → `200` |
| 50.4 | store still M1 only. Tab visible again; **a new websocket was created at once**, with no new `POST /v1/sockets/connect`, so the cached signed URL was reused |
| 51.0 | `phx_join` sent again with the same params; reply `{"status":"ok","response":{}}` |
| 51.0–81.3 | **nothing pushed and no HTTP request.** The store still held only M1, with `unseen_count: 1` although Knock held two messages. |
| 81.7 | **M3** triggered → `200` |
| 82.2 | received `new-message` with `metadata {"total_count":2,"unread_count":2,"unseen_count":2}`; the client fetched `GET …/feeds/{channel}?archived=exclude&mode=compact&before=<M1's cursor>` |
| 82.7 | the store held **M3, M2, M1**; counts 3 / 3 / 3 |

**What happens.** A Notification created while a tab's socket is parked is not delivered when the tab returns. Rejoining the channel neither replays it nor makes the client fetch. It shows up, without a reload, as soon as *any* later Notification for that user triggers a `new-message`. That's because `onNewMessageReceived` fetches with `before` set to the current head's cursor, which returns everything newer than the head ([`feed.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/clients/feed/feed.ts)). Until then the item and the badge are both stale. A reload or an explicit `feedClient.fetch()` would also catch up; that follows from `feed.ts` and wasn't run.

**The React layer adds nothing here.** `KnockFeedProvider` was mounted throughout, and nothing ran on `visibilitychange` except Knock's socket reconnect ([`socket-manager.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/clients/feed/socket-manager.ts), [`api.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/api.ts)).

**The counts in a `new-message` lag by one.** Both payloads carried counts that left out the message that caused them: 0 for M1, and 2 when M3 made three. The client sets the badge from that payload before it fetches ([`feed.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/clients/feed/feed.ts)), so the badge dips or lags for about 0.5 s until the fetch corrects it. I saw this twice; I didn't look into why.

## 2. Is trigger data HTML-escaped in the rendered `body`?

**Observed: no.** `q2-escaping.mjs` sent two messages to `wayfinder-probe-q2`. `q2b-modes.mjs` re-read them, and `q2c-browser.mjs` rendered them in Knock's prebuilt feed. Output is in `output/out-q2-run2.txt`, `out-q2b.txt` and `out-q2c.txt`.

The `body` block's `content` is the template, the same for both messages: `Hey **Probe: {{ data.text }} 👋 - there's a new activity in your workspace.**`. Its `rendered` value, identical in the feed (public key) and in `GET /v1/messages/{id}/content` (secret key), was:

| `data.text` sent | `rendered` |
| --- | --- |
| `<script>alert(1)</script> <img src=x onerror=alert(2)> <b>bold</b> & &amp; &lt;i&gt; "dq" 'sq'` | `<p>Hey <strong>Probe: <script>alert(1)</script> <img src=x onerror=alert(2)> <b>bold</b> & &amp; &lt;i&gt; "dq" 'sq' 👋 - there's a new activity in your workspace.</strong></p>` |
| ``**bold** _em_ [js](javascript:alert(3)) [web](https://example.com) <u>u</u> `code` `` | `<p>Hey <strong>Probe: </strong>bold<strong> <em>em</em> <a href="javascript:alert(3)">js</a> <a href="https://example.com">web</a> <u>u</u> <code class="inline">code</code> 👋 - there's a new activity in your workspace.</strong></p>` |

- **Nothing is escaped.** Tags, attributes, `&`, existing entities and quotes all pass through character for character.
- **The data is parsed as Markdown along with the template.** The data's `**` closed the template's bold early, `_em_` and the backticks became tags, and the `javascript:` link became a real `href`. Raw HTML in the data passes through the Markdown step untouched.
- **In the browser** (Knock's prebuilt `NotificationFeed`, which injects `rendered` with `dangerouslySetInnerHTML`):
  - the `<img onerror>` handler **ran on render**: the replaced `window.alert` recorded `"2"`, and again when the cell re-rendered after a click
  - clicking the `javascript:` link **ran it** (recorded `"3"`)
  - the `<script>` element was in the DOM but didn't run, because `innerHTML` doesn't run scripts
- The trigger's `data` comes back unchanged on the item. Two details:
  - With `mode=compact`, which `@knocklabs/client` sends by default, nested objects and arrays are dropped from `data`. They come back with `mode=rich`, or when no mode is given. This confirms the UI note's source reading.
  - `GET /v1/messages/{id}/content` returned `404` for one message just after it appeared in the feed, and `200` when re-read about a minute later.

Knock's docs say nothing about escaping in in-app templates ([llms-full.txt](https://docs.knock.app/llms-full.txt), searched 2026-11-28).

## 3. Does marking a message interacted from the server also set `read_at`?

**Observed: yes.** `q3-interacted.mjs` sent two messages to `wayfinder-probe-q3` and marked each one interacted from the server with the secret key. It read every engagement timestamp before and after, from the message (`messages.get`) and from the feed item (public key). Output is in `output/out-q3-run2.txt`.

Before marking, both messages had `seen_at`, `read_at`, `interacted_at`, `archived_at`, `link_clicked_at` and `clicked_at` all `null`. `engagement_statuses` was `[]` and the feed meta was `total 2, unread 2, unseen 2`.

| Path | `read_at` | `interacted_at` | `seen_at`, `archived_at`, `link_clicked_at`, `clicked_at` | `engagement_statuses` | Feed meta after |
| --- | --- | --- | --- | --- | --- |
| (a) `knock.messages.markAsInteracted(id, { metadata })` → `PUT /v1/messages/{id}/interacted` | `18:18:26.334981Z` | `18:18:26.344981Z` | `null` | `["read","interacted"]` | unread 1, unseen 2 |
| (b) `POST /v1/messages/batch/interacted` `{message_ids:[id]}` | `18:18:28.371337Z` | `18:18:28.381337Z` | `null` | `["read","interacted"]` | unread 0, unseen 2 |
| (c) click in Knock's `NotificationCell` (`POST /v1/messages/batch/interacted`, public key), from `q2c-browser.mjs` | `18:17:58.155938Z` | `18:17:58.165938Z` | `null` | `["read","interacted"]` | — |

- On every path, `read_at` is set 10 ms *before* `interacted_at`, in the same request. The response, the re-read message and the feed item all agree.
- Interacted does **not** set `seen_at`, so `unseen_count` stays put.
- This contradicts the example response in Knock's OpenAPI spec, which shows `interacted_at` set and `read_at: null` ([openapi.json](https://docs.knock.app/openapi.json), [Mark message as interacted](https://docs.knock.app/api-reference/messages/mark_as_interacted)).
- It fits the feeds page ("mark an individual item as read by clicking on it", [In-app feeds](https://docs.knock.app/integrations/in-app/feeds)) and the guides definition of `read_at` as "last read or interacted with" ([Guide engagement](https://docs.knock.app/in-app-ui/guides/handling-engagement)).

## 4. Does the Free plan's "Powered by Knock" footer apply to a headless UI?

**Observed** in both rounds:
- `GET /v1/users/{id}/feeds/{channel}/settings` with the public key returned `{"features":{"branding_required":true}}`, including for a user who had never been identified (`output/out-p0.txt`, `out-q1-run1.txt`, `out-q1-run2.txt`).
- On the test page, the prebuilt `NotificationFeed` rendered `.rnf-notification-feed__knock-branding` with the text "Powered by Knock". It links to `https://knock.app?utm_source=powered-by-knock&utm_medium=referral&utm_campaign=knock-branding-feed` (`output/out-q1-page.png`).
- The headless list on the same `KnockFeedProvider` store had no footer, and no other element said "Powered by Knock".
- The feed `GET` returned `200` either way, so nothing in the API checks for the footer.

**Read:**
- Only `NotificationFeed` calls `useFeedSettings`, and it renders the link when `branding_required` is true ([`useFeedSettings.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/react-core/src/modules/feed/hooks/useFeedSettings.ts), [`NotificationFeed.tsx`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/react/src/modules/feed/components/NotificationFeed/NotificationFeed.tsx)). A headless UI never fetches the setting.
- Knock's [Terms of Service](https://knock.app/legal/terms-of-service) (last updated March 4, 2026) contain no attribution or "Powered by" requirement. The closest clauses are:
  - **Trademarks:** "Nothing in these Terms of Service or the Service should be construed as granting … any license or right to use any of Knock Trademarks displayed on the Service, without our prior written permission".
  - **Service Content:** "Except as expressly authorized by Knock, you agree not to modify, copy, frame, scrape, rent, lease, loan, sell, distribute, or create derivative works based on the Service or the Service Content".
- The React packages are MIT-licensed (the `license` field of `@knocklabs/react` 0.15.1 and `@knocklabs/react-core` 0.17.1).
- [Pricing](https://knock.app/pricing) lists "Remove Knock branding" under In-app feeds as **No** on Free and **Yes** on Starter and Enterprise, with no description of what it covers.
- The docs mention "Powered by Knock" only for email layouts ([llms-full.txt](https://docs.knock.app/llms-full.txt), template editor FAQ).

**Not settled:** whether Knock considers a Free-plan headless feed without the footer to be within the plan. Nothing published says either way, so only Knock can answer it.

## 5. Does server-rendering `KnockProvider` send `PUT /v1/users/:id` from Node?

**Observed: yes** (round 1, `q5-ssr.mjs`, `output/out-q5.txt`).

How the probe worked:
- It wraps `globalThis.fetch` before `@knocklabs/react` loads, because the client binds `fetch` when its API client is built ([`api.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/api.ts)).
- It calls `renderToString(<KnockProvider apiKey={pk} …><KnockFeedProvider feedId={channel}><NotificationIconButton/><NotificationFeed/></KnockFeedProvider></KnockProvider>)`, waits 3 s, then asks Knock with the secret key whether the user exists.
- Each user was deleted first, and its absence (`404`) confirmed.

| `KnockProvider` props | Requests from the render (public key) | User in Knock afterwards |
| --- | --- | --- |
| `user={{ id, name: "SSR probe A" }}` (default `identificationStrategy: "inline"`) | `PUT /v1/users/wayfinder-probe-ssr-a` body `{"name":"SSR probe A"}` → `200` | **created**, `name: "SSR probe A"` |
| `user={{ id }}` | `PUT /v1/users/wayfinder-probe-ssr-b` body `{}` → `200` | **created**, no properties |
| `userId="…"` (deprecated) | none | not created |
| `user={{ id, name }}` `enabled={false}` | none | not created |
| `user={{ id, name }}` `identificationStrategy="skip"` | none | not created |
| variant A rendered 3 more times | 3 × `PUT` | — |

- In Node 26, `typeof window` is `"undefined"` but `typeof WebSocket` is `"function"`. The client's socket guard checks both ([`api.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/api.ts)), so no socket opened and `/v1/sockets/connect` was never called.
- The server HTML was 2,909 characters for every variant, and held the bell but no footer. `useFeedSettings` runs in an effect, so the settings weren't fetched during the render; no feed `GET` was made either.
- The process exited straight after the last render, so no timers were left behind. (No `userToken` was passed, so there was no refresh timer.)
- This confirms the UI note's reading of [`useAuthenticatedKnockClient.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/react-core/src/modules/core/hooks/useAuthenticatedKnockClient.ts) and [`knock.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/knock.ts). It adds that an id-only `user` object still identifies, and creates an empty user.

## Other things the probes showed

Side checks that bear on other tickets (`p6-failures.mjs`, `p7-delete-recreate.mjs`, `p8-list-after.mjs` and §0; output in `output/out-p6.txt`, `out-p7.txt`, `out-p8.txt`).

- **Enhanced security mode is off.** *Observed in both rounds.*
  - The public key, with no `X-Knock-User-Token`, read a feed and a user (`200`).
  - It created users with `PUT /v1/users/{id}`, from the browser (§1) and from Node (§5).
  - It marked a message interacted and read (§3, path c).
- **Deleting a user doesn't delete their Notifications.** *Observed.*
  - `wayfinder-probe-q3` had 2 messages. After `DELETE /v1/users/wayfinder-probe-q3`, its feed (public key) returned 0 entries. `GET /v1/messages/{id}` still returned each message, with `recipient` and `read_at` intact.
  - `GET /v1/messages` (the environment-wide list) left out all 8 probe messages once their users were deleted, but still listed the 4 to users who exist.
  - `PUT /v1/users/wayfinder-probe-q3` again brought **both old messages back** into the feed, read state included.
- **Reading an unknown user's feed** with the public key returns `200` and `entries: []`, and doesn't create the user. *Observed.* This matches the delivery note §2.
- **`new Knock()` without options throws** `KnockError: The KNOCK_API_KEY environment variable is missing or empty…`. *Observed.* Cadence's `.env` names the secret `KNOCK_SECRET_API_KEY`, so an adapter must pass `apiKey` explicitly. It should also build the client only when the key is set (delivery note §8).
- **A trigger for a workflow that isn't committed fails at once, and isn't retried.** *Observed in round 1.* The SDK threw `NotFoundError` with `status 404` and `error.code "workflow_missing"` after one request.
- **The Node SDK's retries are quick, and idempotent by default.** *Observed against a local HTTP server.*
  - A `503` got 3 attempts (`X-Stainless-Retry-Count` 0, 1, 2), about 0.46 s and then 0.8 s apart, before `InternalServerError` at about 1.25 s.
  - A refused port gave `APIConnectionError` after about 1.3 s.
  - Every non-GET request carries `Idempotency-Key: stainless-node-retry-<uuid>`, and the key is the same on each retry ([`client.ts`](https://github.com/knocklabs/knock-node/blob/v1.41.1/src/client.ts), `defaultIdempotencyKey`). Knock honours that header on trigger ([Idempotent requests](https://docs.knock.app/api-reference/overview/idempotent-requests)).
  - A connection that hangs (60 s timeout per attempt) was **not** tested.
- **The test seam works.** *Observed.* `new Knock({ apiKey, baseURL: "http://127.0.0.1:<port>" })` sent `POST /v1/workflows/wayfinder-probe/trigger` to a plain local HTTP server:
  - with `Authorization: Bearer …`
  - with the body `{"recipients":[{"id":"user_42","name":"Liam"}],"actor":"user_7","data":{"refundRequestId":913}}`
  - and it accepted `{"workflow_run_id":"…"}` back

## Contradictions with the earlier research, and surprises

Where the delivery note and the UI note made a claim that could be run, it held:
- the 30 s park, and the reconnect when the tab is visible again
- `POST /v1/sockets/connect`
- the `feeds:<channel>:<user>` topic
- the badge-only `new-message`, followed by a fetch of newer items
- no refetch on rejoin
- no socket during SSR
- the `PUT` during SSR, and `enabled={false}` or `"skip"` preventing it
- compact mode dropping nested `data`
- the empty feed for an unknown user
- `new Knock()` throwing without a key

Additions and surprises:

1. **The OpenAPI example for interacted is wrong.** The server does set `read_at` (§3).
2. **Trigger data reaches the `body` unescaped and Markdown-parsed** (§2). With Knock's prebuilt cell, that's script execution from trigger data. Anything user-written that Cadence puts in `data` and the template must be escaped first, or not rendered through `body` at all.
3. **A Notification missed while a tab is parked waits for the next one** (§1). No reconnect hook exists, in the client or in React.
4. **Deleted users' Notifications come back** when the id is identified again, and `GET /v1/messages` hides them while the user is deleted. Deleting Knock users therefore doesn't clean up for a reseed (delivery note open question 3).
5. **`new-message` badge counts lag by one** (§1).
6. **An id-only `user` still identifies.** `user={{ id }}` sends `PUT {}` (§5).
7. **The Node SDK adds an idempotency key itself**, and reuses it on every retry. The delivery note said only that the trigger endpoint *accepts* one.
8. **Retries are fast**, about 1.3 s in all. A multi-minute stall comes only from a hanging connection hitting the 60 s timeout.
9. **A socket reconnect reuses the cached signed URL** instead of calling `/v1/sockets/connect` again.
10. **The `.env` keys reached an environment without `wayfinder-probe` until the setup wizard was re-run** (§0). This is the risk [#8](https://github.com/daedalus1215/cohort-005-project/issues/8) and [#12](https://github.com/daedalus1215/cohort-005-project/issues/12) are about. The failure is loud: every send returns `404 workflow_missing`.
11. **Headless Chromium can't hide a tab.** Any automated test of what happens when a tab comes back needs the same `document.hidden` override.

**Bearing on [#6](https://github.com/daedalus1215/cohort-005-project/issues/6)** (Notifications and read state: Knock or `data.db`):
- Server-side read mirroring is simple: one `interacted` call (or a batch) sets both `read_at` and `interacted_at`. But with enhanced security mode off, any browser holding the public key can set the same state for any user, and create or overwrite users. Read state held in Knock is only as trustworthy as that mode.
- If Knock is the store, the feed UI needs a `visibilitychange` → `feedClient.fetch()` hook for prompt catch-up. It also has to treat `body` as untrusted HTML, or render from `data` instead.
- Knock never forgets a message. Neither deleting the user nor re-identifying the id clears it, so reused Cadence ids inherit old feeds. Ids must be namespaced, or old messages archived, if Knock holds the history.

## What's still open

1. Whether "Remove Knock branding" on Free covers headless feeds (Q4). That needs an answer from Knock.
2. A hanging-connection test of the SDK `timeout`, if [#11](https://github.com/daedalus1215/cohort-005-project/issues/11) wants the worst-case stall measured.
3. Why `new-message` counts lag by one, if the badge glitch matters.

## Knock users created

All were deleted; `cleanup.mjs` confirmed each one returns `404` (`output/out-cleanup.txt`, `out-cleanup2.txt`). The 2 non-probe users in the round 2 environment were left alone.

- **Round 1:**
  - `wayfinder-probe-envcheck`
  - `wayfinder-probe-q1` (browser identify)
  - `wayfinder-probe-ssr-a` and `wayfinder-probe-ssr-b` (SSR render; created twice, because §5 was run twice)
- **Round 2:**
  - `wayfinder-probe-verify`
  - `wayfinder-probe-q1`
  - `wayfinder-probe-q2`
  - `wayfinder-probe-q3` (deleted, created again and deleted again by `p7-delete-recreate.mjs`)

The 8 round-2 messages still exist in Knock, because messages can't be deleted. They're attached to the deleted probe ids and would come back if those ids were identified again.

## Sources

Observed: the probe scripts and their output in [`knock-account-checks/`](knock-account-checks/), run 2026-11-28.

Knock docs and site, fetched 2026-11-28:
- [llms-full.txt](https://docs.knock.app/llms-full.txt) (the full docs text, searched for escaping, branding and interacted)
- [openapi.json](https://docs.knock.app/openapi.json) (`/v1/messages/{message_id}/interacted` and `/v1/messages/batch/interacted`)
- [Mark message as interacted](https://docs.knock.app/api-reference/messages/mark_as_interacted)
- [Message statuses](https://docs.knock.app/send-notifications/message-statuses)
- [In-app feeds](https://docs.knock.app/integrations/in-app/feeds)
- [Guide engagement](https://docs.knock.app/in-app-ui/guides/handling-engagement)
- [Environments](https://docs.knock.app/version-control/environments)
- [Idempotent requests](https://docs.knock.app/api-reference/overview/idempotent-requests)
- [Pricing](https://knock.app/pricing)
- [Terms of Service](https://knock.app/legal/terms-of-service)

Knock source, `knocklabs/javascript` at [`f24c79f`](https://github.com/knocklabs/javascript/tree/f24c79feebed3d817d7145c379ff3c8fd5ee8cae) (identical to the installed packages):
- [`packages/client/src/pageVisibility.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/pageVisibility.ts)
- [`packages/client/src/api.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/api.ts)
- [`packages/client/src/knock.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/knock.ts)
- [`packages/client/src/clients/feed/feed.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/clients/feed/feed.ts)
- [`packages/client/src/clients/feed/socket-manager.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/client/src/clients/feed/socket-manager.ts)
- [`packages/react-core/src/modules/feed/hooks/useFeedSettings.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/react-core/src/modules/feed/hooks/useFeedSettings.ts)
- [`packages/react-core/src/modules/core/hooks/useAuthenticatedKnockClient.ts`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/react-core/src/modules/core/hooks/useAuthenticatedKnockClient.ts)
- [`packages/react/src/modules/feed/components/NotificationFeed/NotificationFeed.tsx`](https://github.com/knocklabs/javascript/blob/f24c79feebed3d817d7145c379ff3c8fd5ee8cae/packages/react/src/modules/feed/components/NotificationFeed/NotificationFeed.tsx)

`knocklabs/knock-node` at `v1.41.1`:
- [`src/client.ts`](https://github.com/knocklabs/knock-node/blob/v1.41.1/src/client.ts) (`defaultIdempotencyKey` and the `KNOCK_API_KEY` check)
