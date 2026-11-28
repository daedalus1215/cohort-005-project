// PROTOTYPE — throwaway. Fake Notifications for the feed prototype
// ("What does the notification feed look like in Cadence?", issue #7).
// Built from real courses, lessons and people in data.db so every link goes
// to a real page, but nothing here is stored: read state lives in React state
// and is lost on reload.

import { eq, ne } from "drizzle-orm";
import { db } from "~/db";
import {
  courses,
  enrollments,
  lessons,
  modules,
  users,
  CourseStatus,
  UserRole,
} from "~/db/schema";
import {
  PROTOTYPE_VARIANT_COOKIE,
  type ProtoNotification,
  type ProtoFeed,
} from "~/components/notification-feed.prototype";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type LessonRow = {
  lessonId: number;
  lessonTitle: string;
  courseId: number;
  courseTitle: string;
  courseSlug: string;
  instructorId: number;
  price: number;
};

function lessonPool(): LessonRow[] {
  return db
    .select({
      lessonId: lessons.id,
      lessonTitle: lessons.title,
      courseId: courses.id,
      courseTitle: courses.title,
      courseSlug: courses.slug,
      instructorId: courses.instructorId,
      price: courses.price,
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(eq(courses.status, CourseStatus.Published))
    .all();
}

function pick<T>(list: T[], i: number): T {
  return list[i % list.length];
}

export function buildPrototypeFeed(
  user: { id: number; role: UserRole },
  isTeamAdmin: boolean
): ProtoFeed {
  const now = Date.now();
  const allLessons = lessonPool();
  const others = db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, avatarUrl: users.avatarUrl })
    .from(users)
    .where(ne(users.id, user.id))
    .all();
  const students = others.filter((u) => u.role === UserRole.Student);
  const instructorsById = new Map(
    db
      .select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })
      .from(users)
      .where(eq(users.role, UserRole.Instructor))
      .all()
      .map((u) => [u.id, u])
  );

  const enrolledCourseIds = new Set(
    db
      .select({ courseId: enrollments.courseId })
      .from(enrollments)
      .where(eq(enrollments.userId, user.id))
      .all()
      .map((e) => e.courseId)
  );
  const ownCourseLessons = allLessons.filter(
    (l) => l.instructorId === user.id
  );
  const enrolledLessons = allLessons.filter((l) =>
    enrolledCourseIds.has(l.courseId)
  );
  const paidCourses = dedupeCourses(allLessons.filter((l) => l.price > 0));

  // Lessons this person can open, for Replies to land on.
  const openableLessons =
    user.role === UserRole.Instructor && ownCourseLessons.length
      ? ownCourseLessons
      : user.role === UserRole.Admin
        ? allLessons
        : enrolledLessons.length
          ? enrolledLessons
          : allLessons;

  let seq = 0;
  const make = (
    n: Omit<ProtoNotification, "id" | "createdAt" | "seenAt" | "readAt">,
    agoMs: number,
    state: "unseen" | "seen" | "read"
  ): ProtoNotification => {
    const createdAt = new Date(now - agoMs).toISOString();
    const later = new Date(now - agoMs + 5 * MINUTE).toISOString();
    return {
      ...n,
      id: `fixture-${++seq}`,
      createdAt,
      seenAt: state === "unseen" ? null : later,
      readAt: state === "read" ? later : null,
    };
  };

  const reply = (
    i: number,
    wording: ProtoNotification["replyWording"],
    agoMs: number,
    state: "unseen" | "seen" | "read"
  ) => {
    const l = pick(openableLessons, i * 3 + 1);
    const instructor = instructorsById.get(l.instructorId);
    const person =
      wording === "answered" && instructor
        ? instructor
        : pick(students, i + 2);
    return make(
      {
        kind: "reply",
        replyWording: wording,
        personName: person.name,
        personAvatarUrl: person.avatarUrl ?? null,
        courseTitle: l.courseTitle,
        courseSlug: l.courseSlug,
        lessonTitle: l.lessonTitle,
        lessonId: l.lessonId,
      },
      agoMs,
      state
    );
  };

  const refundDecided = (
    i: number,
    kind: "refund_approved" | "refund_declined",
    agoMs: number,
    state: "unseen" | "seen" | "read"
  ) => {
    const c = pick(paidCourses, i);
    return make(
      {
        kind,
        courseTitle: c.courseTitle,
        amountCents: kind === "refund_approved" ? c.price : undefined,
      },
      agoMs,
      state
    );
  };

  const items: ProtoNotification[] = [];
  const ringPool: Omit<ProtoNotification, "id" | "createdAt" | "seenAt" | "readAt">[] = [];

  if (user.role === UserRole.Admin) {
    for (let i = 0; i < 5; i++) {
      const c = pick(paidCourses, i);
      const buyer = pick(students, i * 2);
      items.push(
        make(
          {
            kind: "refund_raised",
            personEmail: buyer.email,
            personName: buyer.name,
            personAvatarUrl: buyer.avatarUrl ?? null,
            courseTitle: c.courseTitle,
          },
          [4 * MINUTE, 50 * MINUTE, 5 * HOUR, 2 * DAY, 9 * DAY][i],
          (["unseen", "unseen", "seen", "read", "read"] as const)[i]
        )
      );
    }
    items.push(reply(0, "replied_comment", 3 * DAY, "read"));
    for (let i = 5; i < 9; i++) {
      const c = pick(paidCourses, i);
      const buyer = pick(students, i * 2);
      ringPool.push({
        kind: "refund_raised",
        personEmail: buyer.email,
        personName: buyer.name,
        personAvatarUrl: buyer.avatarUrl ?? null,
        courseTitle: c.courseTitle,
      });
    }
  } else if (user.role === UserRole.Instructor) {
    const lessonsForQuestions = ownCourseLessons.length
      ? ownCourseLessons
      : allLessons;
    const ages = [2 * MINUTE, 35 * MINUTE, 3 * HOUR, 20 * HOUR, 2 * DAY, 4 * DAY, 12 * DAY];
    const states = ["unseen", "unseen", "seen", "seen", "read", "read", "read"] as const;
    for (let i = 0; i < ages.length; i++) {
      const l = pick(lessonsForQuestions, i * 2);
      const s = pick(students, i);
      items.push(
        make(
          {
            kind: "question_asked",
            personName: s.name,
            personAvatarUrl: s.avatarUrl ?? null,
            courseTitle: l.courseTitle,
            lessonTitle: l.lessonTitle,
          },
          ages[i],
          states[i]
        )
      );
    }
    items.splice(3, 0, reply(1, "replied_comment", 6 * HOUR, "read"));
    for (let i = 7; i < 11; i++) {
      const l = pick(lessonsForQuestions, i * 2);
      const s = pick(students, i);
      ringPool.push({
        kind: "question_asked",
        personName: s.name,
        personAvatarUrl: s.avatarUrl ?? null,
        courseTitle: l.courseTitle,
        lessonTitle: l.lessonTitle,
      });
    }
  } else {
    // Student, and maybe a Team Admin.
    if (isTeamAdmin) {
      const teamCourse = pick(paidCourses, 2);
      const ages = [6 * MINUTE, 2 * HOUR, 26 * HOUR, 5 * DAY];
      const states = ["unseen", "seen", "read", "read"] as const;
      for (let i = 0; i < ages.length; i++) {
        const s = pick(students, i + 4);
        items.push(
          make(
            {
              kind: "seat_claimed",
              personEmail: s.email,
              personName: s.name,
              personAvatarUrl: s.avatarUrl ?? null,
              courseTitle: teamCourse.courseTitle,
            },
            ages[i],
            states[i]
          )
        );
      }
      items.push(refundDecided(3, "refund_approved", 8 * DAY, "read"));
      for (let i = 8; i < 12; i++) {
        const s = pick(students, i);
        ringPool.push({
          kind: "seat_claimed",
          personEmail: s.email,
          personName: s.name,
          personAvatarUrl: s.avatarUrl ?? null,
          courseTitle: teamCourse.courseTitle,
        });
      }
    }
    items.push(
      reply(0, "answered", 12 * MINUTE, "unseen"),
      reply(1, "replied_question", 3 * HOUR, "seen"),
      refundDecided(0, "refund_approved", 28 * HOUR, "read"),
      reply(2, "replied_comment", 3 * DAY, "read"),
      refundDecided(1, "refund_declined", 6 * DAY, "read"),
      reply(3, "answered", 15 * DAY, "read")
    );
    for (let i = 4; i < 8; i++) {
      const r = reply(
        i,
        (["answered", "replied_question", "replied_comment"] as const)[i % 3],
        0,
        "unseen"
      );
      const { id: _i, createdAt: _c, seenAt: _s, readAt: _r, ...rest } = r;
      ringPool.push(rest);
    }
    ringPool.splice(1, 0, {
      kind: "refund_declined",
      courseTitle: pick(paidCourses, 4).courseTitle,
    });
  }

  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { items, ringPool };
}

function dedupeCourses(rows: LessonRow[]): LessonRow[] {
  const seen = new Set<number>();
  return rows.filter((r) => {
    if (seen.has(r.courseId)) return false;
    seen.add(r.courseId);
    return true;
  });
}

export function readPrototypeVariant(request: Request): string {
  const fromUrl = new URL(request.url).searchParams.get("variant");
  if (fromUrl) return fromUrl;
  const cookie = request.headers.get("Cookie") ?? "";
  const match = cookie.match(
    new RegExp(`(?:^|;\\s*)${PROTOTYPE_VARIANT_COOKIE}=([A-Z])`)
  );
  return match?.[1] ?? "A";
}

