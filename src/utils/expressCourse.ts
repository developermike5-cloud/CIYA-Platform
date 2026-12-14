import { Course, CourseDay } from '../types';

/**
 * CIYA Express course builder.
 *
 * A returning student (someone who already finished their first beginner
 * course) takes every further beginner course as an EXPRESS version: three
 * self-paced modules with no assignments and no certificate, built from the
 * standard course by dropping the material that repeats across the beginner
 * courses. The arrangement below was dictated by the admin on 2026-12-14 and
 * applies uniformly to all three beginner courses:
 *
 *   Module 1 = Day 1 lessons 1, 4 and 5 (day-1 lessons 2 and 3 are the
 *              cross-course repeated material and are dropped).
 *   Module 2 = Day 3 lessons + Day 4 lessons, combined in original order.
 *   Module 3 = Day 5 lessons.
 *   Day 2 is dropped entirely (all of its lessons repeat across the three
 *   beginner courses).
 *
 * Lesson comprehension quizzes stay (the admin confirmed 2026-12-14): they
 * gate progression instantly, with no waiting on admin review. Assignments
 * are stripped, so nothing in express waits on an admin approval.
 */
export function buildExpressClone(course: Course): Course {
  const days = Array.isArray(course.days) ? course.days : [];

  const pickLessons = (day: CourseDay | undefined, indices: number[]) =>
    day && Array.isArray(day.videos)
      ? indices.filter((i) => i < day.videos.length).map((i) => day.videos[i])
      : [];

  const module1Lessons = pickLessons(days[0], [0, 3, 4]);
  const module2Lessons = [
    ...(days[2]?.videos || []),
    ...(days[3]?.videos || []),
  ];
  const module3Lessons = days[4]?.videos || [];

  const modules: CourseDay[] = [
    {
      dayNumber: 1,
      title: 'MODULE 1',
      description: days[0]?.description,
      videos: module1Lessons,
    },
    {
      dayNumber: 2,
      title: 'MODULE 2',
      description: days[2]?.description,
      videos: module2Lessons,
    },
    {
      dayNumber: 3,
      title: 'MODULE 3',
      description: days[4]?.description,
      videos: module3Lessons,
    },
  ];

  const now = new Date().toISOString();
  return {
    ...course,
    id: `${course.id}-express`,
    // No '(Express)' suffix: students must never see the word 'express'.
    // The admin list tells the two apart via the Express duration badge.
    title: course.title,
    durationMode: 'express',
    isCloned: true,
    clonedFromId: course.id,
    tier: 'beginner',
    level: 'Beginner',
    price: 0,
    publish_status: 'Published',
    status: 'published',
    isLocked: false,
    days: modules,
    createdAt: now,
    updatedAt: now,
  };
}

/** Find the express version of a standard course in a course list. */
export function findExpressClone(courses: Course[], standardCourseId?: string): Course | undefined {
  if (!standardCourseId) return undefined;
  return courses.find(
    (c) => c.clonedFromId === standardCourseId && c.isCloned && c.durationMode === 'express'
  );
}
