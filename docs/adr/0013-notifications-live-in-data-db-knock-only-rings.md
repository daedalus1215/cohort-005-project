# Notifications live in data.db, and Knock only rings the doorbell

Each Notification is a row in `data.db`, one per recipient, and that row holds all of its state, including whether it has been read. Cadence's own loaders draw the bell, the unread count and the feed, and marking a Notification read is a Cadence action. Knock's only job is to tell an open tab that something new has arrived. After the rows are written, Cadence triggers one Knock workflow per event with empty `data` and the recipients' ids. The tab then fetches its feed from Cadence again. Nothing in Cadence reads or updates Knock's copy of a Notification or its read state.

Keeping the rows in `data.db` means the feed works without Knock's keys, tests can check Notifications in the in-memory database, ADR 0006 holds, and the unread count is in the server-rendered HTML.

## Considered Options

- **Knock stores Notifications and their read state, and its prebuilt bell and popover draw the feed.** Rejected. Knock has no fake or offline mode, so without keys there would be no feed and tests would have nothing to read. Knock's components render an empty shell on the server, and their CSS overrides Tailwind's layers. It would also be an exception to ADR 0006.
- **Read state in `data.db`, with every change also sent to Knock.** Rejected. Copying read state to Knock only helps if something reads Knock's copy, and the only reader would be Knock's prebuilt feed. That feed also writes read and seen state to Knock straight from the browser, so the copy would have to be synced in both directions. A trigger returns no message ids to copy against, and Knock's message-status endpoint allows only 5 requests a second.

## Consequences

- Cadence builds the feed's frame itself (popover, list, marking read) instead of using Knock's prebuilt components.
- Knock still keeps one feed message per recipient. They pile up unread in Knock and nothing reads them. Each one counts towards the Free plan's 10,000 messages a month.
- A failed or missing ring loses only the live update. The Notification is already in the feed and shows up on the next navigation, reload, or fetch when a hidden tab becomes visible again.
- Moving the store into Knock later would mean migrating every Notification and rewriting the feed.
