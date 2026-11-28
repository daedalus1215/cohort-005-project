// PROTOTYPE — throwaway. Four variants of the Notification feed, switchable
// with ?variant=A|B|C|D on any page inside the app layout, for
// "What does the notification feed look like in Cadence?" (issue #7).
//
//   A  ★ CHOSEN. Bell in the sidebar header → popover. Count = unseen:
//      opening the popover clears it; rows stay highlighted until read.
//      Hover a row to mark it read or unread (unread doesn't touch the count).
//      Toast per new Notification, "View" marks it read; two or more at once
//      get one summary toast that opens the popover. A toast never marks seen.
//   B  "Notifications" row in the sidebar nav → side panel. Count = unseen:
//      opening the panel clears the count, rows stay unread until clicked.
//      No toast; the row's bell bounces.
//   C  "Notifications" row in the sidebar nav → its own page (/notifications).
//      Count = unread. Unread/All tabs, per-row read/unread. Toast with "View".
//   D  Bell floating over the page, top right → dropdown. Count = unseen.
//      The toast is the Notification itself: click it to open it.
//
// Everything is in memory: a reload brings the fixtures back.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { NavLink, useNavigate } from "react-router";
import { Dialog, Popover } from "radix-ui";
import { toast } from "sonner";
import {
  Bell,
  Check,
  CheckCheck,
  CircleCheck,
  CircleX,
  Inbox,
  MessageCircleQuestion,
  Receipt,
  Reply,
  UserPlus,
  X,
} from "lucide-react";
import { cn, formatPrice, formatRelativeTime } from "~/lib/utils";
import { UserAvatar } from "~/components/user-avatar";
import { Button } from "~/components/ui/button";

// ─── Data ────────────────────────────────────────────────────────────────

export type ProtoKind =
  | "refund_raised"
  | "refund_approved"
  | "refund_declined"
  | "question_asked"
  | "reply"
  | "seat_claimed";

export interface ProtoNotification {
  id: string;
  kind: ProtoKind;
  createdAt: string;
  seenAt: string | null;
  readAt: string | null;
  courseTitle: string;
  courseSlug?: string;
  lessonTitle?: string;
  lessonId?: number;
  personName?: string;
  personEmail?: string;
  personAvatarUrl?: string | null;
  amountCents?: number;
  replyWording?: "answered" | "replied_question" | "replied_comment";
}

export type ProtoNotificationSeed = Omit<
  ProtoNotification,
  "id" | "createdAt" | "seenAt" | "readAt"
>;

export interface ProtoFeed {
  items: ProtoNotification[];
  ringPool: ProtoNotificationSeed[];
}

type Seg = { text: string; role?: "person" | "course" | "lesson" | "amount" };

function segments(n: ProtoNotification): Seg[] {
  const course: Seg = { text: n.courseTitle, role: "course" };
  const lesson: Seg = { text: n.lessonTitle ?? "", role: "lesson" };
  switch (n.kind) {
    case "refund_raised":
      return [
        { text: n.personEmail ?? "", role: "person" },
        { text: " raised a refund request for " },
        course,
        { text: "." },
      ];
    case "refund_approved":
      return [
        { text: "Your refund request for " },
        course,
        { text: " was approved. " },
        { text: formatPrice(n.amountCents), role: "amount" },
        { text: " is on its way back to you." },
      ];
    case "refund_declined":
      return [
        { text: "Your refund request for " },
        course,
        { text: " was declined. Our note in Settings says why." },
      ];
    case "question_asked":
      return [
        { text: n.personName ?? "", role: "person" },
        { text: " asked a question on " },
        lesson,
        { text: " in " },
        course,
        { text: "." },
      ];
    case "reply": {
      const verb =
        n.replyWording === "answered"
          ? " answered your question on "
          : n.replyWording === "replied_question"
            ? " replied to your question on "
            : " replied to your comment on ";
      return [
        { text: n.personName ?? "", role: "person" },
        { text: verb },
        lesson,
        { text: " in " },
        course,
        { text: "." },
      ];
    }
    case "seat_claimed":
      return [
        { text: n.personEmail ?? "", role: "person" },
        { text: " claimed a seat on your team licence for " },
        course,
        { text: "." },
      ];
  }
}

function plainText(n: ProtoNotification) {
  return segments(n)
    .map((s) => s.text)
    .join("");
}

function hrefFor(n: ProtoNotification) {
  switch (n.kind) {
    case "refund_raised":
      return "/admin/refunds";
    case "refund_approved":
    case "refund_declined":
      return "/settings";
    case "question_asked":
      return "/instructor/questions";
    case "reply":
      return `/courses/${n.courseSlug}/lessons/${n.lessonId}`;
    case "seat_claimed":
      return "/team";
  }
}

const kindMeta: Record<
  ProtoKind,
  { icon: typeof Bell; tint: string; label: string }
> = {
  refund_raised: {
    icon: Receipt,
    tint: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    label: "Refund request",
  },
  refund_approved: {
    icon: CircleCheck,
    tint: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    label: "Refund",
  },
  refund_declined: {
    icon: CircleX,
    tint: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
    label: "Refund",
  },
  question_asked: {
    icon: MessageCircleQuestion,
    tint: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    label: "Question",
  },
  reply: {
    icon: Reply,
    tint: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
    label: "Reply",
  },
  seat_claimed: {
    icon: UserPlus,
    tint: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300",
    label: "Team",
  },
};

function KindIcon({
  kind,
  className,
}: {
  kind: ProtoKind;
  className?: string;
}) {
  const { icon: Icon, tint } = kindMeta[kind];
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full",
        tint,
        className
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

function Sentence({
  n,
  styles,
}: {
  n: ProtoNotification;
  styles: Partial<Record<NonNullable<Seg["role"]> | "plain", string>>;
}) {
  return (
    <>
      {segments(n).map((s, i) => (
        <span key={i} className={styles[s.role ?? "plain"]}>
          {s.text}
        </span>
      ))}
    </>
  );
}

function When({ iso, className }: { iso: string; className?: string }) {
  return (
    <time
      dateTime={iso}
      suppressHydrationWarning
      className={cn("text-xs text-muted-foreground", className)}
    >
      {formatRelativeTime(iso)}
    </time>
  );
}

// ─── In-memory state ─────────────────────────────────────────────────────

type FeedCtx = {
  items: ProtoNotification[];
  unreadCount: number;
  unseenCount: number;
  markRead(id: string): void;
  markUnread(id: string): void;
  markSeen(id: string): void;
  markAllRead(): void;
  markAllSeen(): void;
  ring(count?: number): void;
  listeners: React.RefObject<Set<(ns: ProtoNotification[]) => void>>;
};

const Ctx = createContext<FeedCtx | null>(null);

export function useFeed() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useFeed outside NotificationFeedProvider");
  return ctx;
}

function useRingListener(cb: (ns: ProtoNotification[]) => void) {
  const { listeners } = useFeed();
  const latest = useRef(cb);
  latest.current = cb;
  useEffect(() => {
    const fn = (ns: ProtoNotification[]) => latest.current(ns);
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, [listeners]);
}

const stamp = () => new Date().toISOString();

export function NotificationFeedProvider({
  feed,
  children,
}: {
  feed: ProtoFeed | null;
  children: ReactNode;
}) {
  const [items, setItems] = useState<ProtoNotification[]>(feed?.items ?? []);
  const ringIndex = useRef(0);
  const listeners = useRef(new Set<(ns: ProtoNotification[]) => void>());

  const update = useCallback(
    (fn: (n: ProtoNotification) => ProtoNotification, id?: string) =>
      setItems((xs) => xs.map((n) => (id === undefined || n.id === id ? fn(n) : n))),
    []
  );

  const value = useMemo<FeedCtx>(
    () => ({
      items,
      unreadCount: items.filter((n) => !n.readAt).length,
      unseenCount: items.filter((n) => !n.seenAt).length,
      markRead: (id) =>
        update((n) => ({ ...n, seenAt: n.seenAt ?? stamp(), readAt: n.readAt ?? stamp() }), id),
      markUnread: (id) => update((n) => ({ ...n, readAt: null }), id),
      markSeen: (id) => update((n) => ({ ...n, seenAt: n.seenAt ?? stamp() }), id),
      markAllRead: () =>
        update((n) => ({ ...n, seenAt: n.seenAt ?? stamp(), readAt: n.readAt ?? stamp() })),
      markAllSeen: () => update((n) => ({ ...n, seenAt: n.seenAt ?? stamp() })),
      ring: (count = 1) => {
        if (!feed || feed.ringPool.length === 0) return;
        const ns: ProtoNotification[] = Array.from({ length: count }, (_, i) => ({
          ...feed.ringPool[ringIndex.current++ % feed.ringPool.length],
          id: `rung-${Date.now()}-${i}`,
          createdAt: stamp(),
          seenAt: null,
          readAt: null,
        }));
        setItems((xs) => [...ns, ...xs]);
        listeners.current.forEach((cb) => cb(ns));
      },
      listeners,
    }),
    [items, feed, update]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count === 0) return null;
  return (
    <span
      className={cn(
        "flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white",
        className
      )}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

const navRow = (active: boolean) =>
  cn(
    "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
    active
      ? "bg-sidebar-accent text-sidebar-accent-foreground"
      : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
  );

// ─── Variant A: sidebar-header bell → popover ────────────────────────────

export function VariantABell() {
  const { items, unreadCount, unseenCount, markRead, markUnread, markAllRead, markAllSeen } =
    useFeed();
  const [open, setOpenState] = useState(false);
  const navigate = useNavigate();
  const setOpen = (o: boolean) => {
    setOpenState(o);
    if (o) markAllSeen();
  };

  useRingListener((ns) => {
    if (ns.length === 1) {
      const [n] = ns;
      toast(plainText(n), {
        action: {
          label: "View",
          onClick: () => {
            markRead(n.id);
            navigate(hrefFor(n));
          },
        },
      });
    } else {
      toast(`${ns.length} new notifications`, {
        action: { label: "Open", onClick: () => setOpen(true) },
      });
    }
  });

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          aria-label={`Notifications, ${unseenCount} new`}
          className={cn(
            "relative rounded-md p-1.5 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            open && "bg-sidebar-accent text-sidebar-accent-foreground"
          )}
        >
          <Bell className="size-4" />
          <CountBadge count={unseenCount} className="absolute -top-1 -right-1" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={14}
          className="z-50 w-96 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div className="text-sm font-semibold">Notifications</div>
            <button
              onClick={markAllRead}
              disabled={unreadCount === 0}
              className="text-xs font-medium text-primary hover:underline disabled:pointer-events-none disabled:text-muted-foreground"
            >
              Mark all as read
            </button>
          </div>
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              No notifications yet.
            </div>
          ) : (
            <ul className="max-h-[28rem] divide-y overflow-y-auto">
              {items.map((n) => (
                <li key={n.id} className="group relative">
                  <button
                    onClick={() => {
                      markRead(n.id);
                      setOpen(false);
                      navigate(hrefFor(n));
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-3 pr-10 text-left transition-colors hover:bg-accent",
                      !n.readAt && "bg-primary/5"
                    )}
                  >
                    <KindIcon kind={n.kind} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-snug">
                        <Sentence
                          n={n}
                          styles={{ course: "font-semibold", lesson: "font-semibold" }}
                        />
                      </p>
                      <When iso={n.createdAt} />
                    </div>
                  </button>
                  <button
                    onClick={() => (n.readAt ? markUnread(n.id) : markRead(n.id))}
                    title={n.readAt ? "Mark as unread" : "Mark as read"}
                    aria-label={n.readAt ? "Mark as unread" : "Mark as read"}
                    className="absolute top-3 right-3 flex size-6 items-center justify-center rounded-full hover:bg-background"
                  >
                    {n.readAt ? (
                      <span className="size-2 rounded-full ring-1 ring-muted-foreground/50 opacity-0 group-hover:opacity-100" />
                    ) : (
                      <span className="size-2 rounded-full bg-primary" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ─── Variant B: nav row → side panel, seen ≠ read ────────────────────────

function groupByAge(items: ProtoNotification[]) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const weekAgo = startOfToday.getTime() - 6 * 86_400_000;
  const groups: { label: string; items: ProtoNotification[] }[] = [
    { label: "Today", items: [] },
    { label: "This week", items: [] },
    { label: "Earlier", items: [] },
  ];
  for (const n of items) {
    const t = new Date(n.createdAt).getTime();
    groups[t >= startOfToday.getTime() ? 0 : t >= weekAgo ? 1 : 2].items.push(n);
  }
  return groups.filter((g) => g.items.length > 0);
}

function ActorAvatar({ n }: { n: ProtoNotification }) {
  const Icon = kindMeta[n.kind].icon;
  return (
    <div className="relative shrink-0">
      {n.personName ? (
        <UserAvatar name={n.personName} avatarUrl={n.personAvatarUrl ?? null} className="size-9" />
      ) : (
        <div className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
          C
        </div>
      )}
      <span
        className={cn(
          "absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full ring-2 ring-background",
          kindMeta[n.kind].tint
        )}
      >
        <Icon className="size-3" />
      </span>
    </div>
  );
}

export function VariantBNav() {
  const { items, unseenCount, unreadCount, markAllSeen, markSeen, markRead, markAllRead } =
    useFeed();
  const [open, setOpen] = useState(false);
  const [bounce, setBounce] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const navigate = useNavigate();

  useRingListener((ns) => {
    if (openRef.current) {
      ns.forEach((n) => markSeen(n.id));
    } else {
      setBounce(true);
      setTimeout(() => setBounce(false), 2000);
    }
  });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) markAllSeen();
      }}
    >
      <Dialog.Trigger asChild>
        <button className={navRow(open)}>
          <Bell className={cn("size-4", bounce && "animate-bounce")} />
          Notifications
          {unseenCount > 0 && (
            <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[11px] leading-none font-semibold text-primary-foreground">
              {unseenCount}
            </span>
          )}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-y-0 right-0 left-56 z-40 bg-black/20" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-56 z-50 flex w-[26rem] flex-col border-r bg-background shadow-xl"
        >
          <div className="flex items-center gap-3 border-b px-5 py-4">
            <div className="flex-1">
              <Dialog.Title className="text-base font-semibold">Notifications</Dialog.Title>
              <div className="text-xs text-muted-foreground">
                {unreadCount === 0 ? "All read" : `${unreadCount} unread`}
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={markAllRead} disabled={unreadCount === 0}>
              <CheckCheck className="size-4" />
              Mark all as read
            </Button>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close">
                <X className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto">
            {items.length === 0 && (
              <div className="px-5 py-16 text-center text-sm text-muted-foreground">
                Nothing here yet. When something concerns you, it shows up here.
              </div>
            )}
            {groupByAge(items).map((g) => (
              <section key={g.label}>
                <h3 className="sticky top-0 bg-background/95 px-5 pt-4 pb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase backdrop-blur">
                  {g.label}
                </h3>
                <ul>
                  {g.items.map((n) => (
                    <li key={n.id} className="group relative">
                      <button
                        onClick={() => {
                          markRead(n.id);
                          setOpen(false);
                          navigate(hrefFor(n));
                        }}
                        className={cn(
                          "flex w-full items-start gap-3 px-5 py-3 pr-12 text-left transition-colors hover:bg-accent",
                          !n.readAt && "bg-accent/60"
                        )}
                      >
                        <ActorAvatar n={n} />
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              "text-sm leading-snug text-muted-foreground",
                              !n.readAt && "text-foreground/80"
                            )}
                          >
                            <Sentence
                              n={n}
                              styles={{
                                person: "font-semibold text-foreground",
                                course: "font-medium text-foreground",
                                lesson: "font-medium text-foreground",
                                amount: "font-medium text-foreground",
                              }}
                            />
                          </p>
                          <When iso={n.createdAt} />
                        </div>
                      </button>
                      {!n.readAt && (
                        <button
                          onClick={() => markRead(n.id)}
                          title="Mark as read"
                          aria-label="Mark as read"
                          className="absolute top-3 right-4 rounded-md p-1.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-background hover:text-foreground"
                        >
                          <Check className="size-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// ─── Variant C: nav row → its own page ───────────────────────────────────

export function VariantCNav() {
  const { unreadCount, markRead } = useFeed();
  const navigate = useNavigate();

  useRingListener((ns) => {
    ns.forEach((n) =>
      toast(plainText(n), {
        action: {
          label: "View",
          onClick: () => {
            markRead(n.id);
            navigate(hrefFor(n));
          },
        },
      })
    );
  });

  return (
    <NavLink to="/notifications" className={({ isActive }) => navRow(isActive)}>
      <Inbox className="size-4" />
      Notifications
      {unreadCount > 0 && (
        <span className="ml-auto rounded-full bg-sidebar-accent px-1.5 py-0.5 text-[11px] leading-none font-semibold text-sidebar-accent-foreground ring-1 ring-sidebar-border">
          {unreadCount}
        </span>
      )}
    </NavLink>
  );
}

export function NotificationsPageC() {
  const { items, unreadCount, markRead, markUnread, markAllRead } = useFeed();
  const [tab, setTab] = useState<"unread" | "all">("unread");
  const navigate = useNavigate();
  const shown = tab === "unread" ? items.filter((n) => !n.readAt) : items;

  return (
    <div className="mx-auto max-w-4xl p-6 lg:p-8">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Things that happened in Cadence that concern you.
          </p>
        </div>
        <Button variant="outline" onClick={markAllRead} disabled={unreadCount === 0}>
          <CheckCheck className="size-4" />
          Mark all as read
        </Button>
      </div>

      <div className="mb-4 flex gap-1 border-b">
        {(["unread", "all"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              tab === t
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t === "unread" ? `Unread (${unreadCount})` : `All (${items.length})`}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="rounded-lg border border-dashed px-6 py-16 text-center text-sm text-muted-foreground">
          {tab === "unread" ? "You're all caught up." : "No notifications yet."}
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {shown.map((n) => (
            <li
              key={n.id}
              className={cn(
                "flex items-center gap-4 border-l-2 px-4 py-3",
                n.readAt ? "border-l-transparent" : "border-l-primary bg-primary/5"
              )}
            >
              <KindIcon kind={n.kind} />
              <button
                onClick={() => {
                  markRead(n.id);
                  navigate(hrefFor(n));
                }}
                className="min-w-0 flex-1 text-left"
              >
                <div className="text-xs font-medium text-muted-foreground">
                  {kindMeta[n.kind].label}
                </div>
                <p className={cn("text-sm hover:underline", !n.readAt && "font-medium")}>
                  <Sentence n={n} styles={{ course: "italic", lesson: "italic" }} />
                </p>
              </button>
              <div className="w-28 shrink-0 text-right">
                <When iso={n.createdAt} className="block" />
                <time
                  suppressHydrationWarning
                  className="block text-[11px] text-muted-foreground/70"
                >
                  {new Date(n.createdAt).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="w-28 shrink-0"
                onClick={() => (n.readAt ? markUnread(n.id) : markRead(n.id))}
              >
                {n.readAt ? "Mark as unread" : "Mark as read"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Variant D: bell over the page → dropdown; the toast is the item ─────

export function VariantDBell() {
  const { items, unseenCount, unreadCount, markAllSeen, markRead, markAllRead } = useFeed();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useRingListener((ns) => ns.forEach((n) => {
    toast.custom(
      (id) => (
        <button
          onClick={() => {
            markRead(n.id);
            toast.dismiss(id);
            navigate(hrefFor(n));
          }}
          className="flex w-[356px] items-start gap-3 rounded-lg border bg-background p-4 text-left text-foreground shadow-lg hover:bg-accent"
        >
          <KindIcon kind={n.kind} />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted-foreground">
              {kindMeta[n.kind].label} · just now
            </div>
            <p className="text-sm leading-snug">
              <Sentence n={n} styles={{ person: "font-semibold", course: "font-semibold", lesson: "font-semibold" }} />
            </p>
          </div>
        </button>
      ),
      { duration: 8000 }
    );
  }));

  const unread = items.filter((n) => !n.readAt);
  const earlier = items.filter((n) => n.readAt);

  const row = (n: ProtoNotification) => (
    <li key={n.id}>
      <button
        onClick={() => {
          markRead(n.id);
          setOpen(false);
          navigate(hrefFor(n));
        }}
        className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-accent"
      >
        <KindIcon kind={n.kind} className="mt-0.5 size-6 [&_svg]:size-3" />
        <p className={cn("line-clamp-2 flex-1 text-[13px] leading-snug", n.readAt && "text-muted-foreground")}>
          <Sentence n={n} styles={{}} />
        </p>
        <When iso={n.createdAt} className="shrink-0 pt-0.5 text-[11px]" />
      </button>
    </li>
  );

  return (
    <div className="fixed top-3 right-4 z-40">
      <Popover.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) markAllSeen();
        }}
      >
        <Popover.Trigger asChild>
          <button
            aria-label={`Notifications, ${unseenCount} new`}
            className="relative flex size-9 items-center justify-center rounded-full border bg-background shadow-sm transition-colors hover:bg-accent"
          >
            <Bell className="size-4" />
            <CountBadge count={unseenCount} className="absolute -top-1 -right-1" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="end"
            sideOffset={8}
            className="z-50 w-[22rem] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl"
          >
            <div className="max-h-[26rem] overflow-y-auto py-1">
              {items.length === 0 && (
                <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                  No notifications yet.
                </div>
              )}
              {unread.length > 0 && (
                <>
                  <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Unread
                  </div>
                  <ul>{unread.map(row)}</ul>
                </>
              )}
              {earlier.length > 0 && (
                <>
                  <div className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Earlier
                  </div>
                  <ul>{earlier.map(row)}</ul>
                </>
              )}
            </div>
            <div className="border-t px-3 py-2 text-right">
              <button
                onClick={markAllRead}
                disabled={unreadCount === 0}
                className="text-xs font-medium text-primary hover:underline disabled:pointer-events-none disabled:text-muted-foreground"
              >
                Mark all as read
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

// ─── Prototype-only controls (live in the switcher bar) ──────────────────

export function FeedPrototypeControls() {
  const { items, unreadCount, unseenCount, ring } = useFeed();
  return (
    <>
      <button
        onClick={() => ring()}
        className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold hover:bg-white/25"
        title="Pretend Knock rang: a new Notification arrives in this tab"
      >
        🔔 Ring
      </button>
      <button
        onClick={() => ring(3)}
        className="rounded-full bg-white/15 px-2 py-1 text-xs font-semibold hover:bg-white/25"
        title="Three arrive at once, like a hidden tab catching up"
      >
        ×3
      </button>
      <span className="font-mono text-[11px] text-white/70">
        unread {unreadCount} · unseen {unseenCount} · total {items.length}
      </span>
    </>
  );
}

export const PROTOTYPE_VARIANT_COOKIE = "proto-feed-variant";

export const FEED_VARIANTS = [
  { key: "A", name: "★ Sidebar bell → popover, seen ≠ read" },
  { key: "B", name: "Nav row → side panel, seen ≠ read" },
  { key: "C", name: "Nav row → its own page" },
  { key: "D", name: "Bell over the page, toast is the item" },
];
