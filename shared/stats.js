// Class statistics for one grade book (GET /api/grades/book). Used by the Nilai tab; tested on the server.

const round1 = (x) => Math.round(x * 10) / 10;
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

/** Score bands for the spread chart, highest first. */
export const BANDS = [
  { key: '90', min: 90, max: 100 },
  { key: '80', min: 80, max: 89.99 },
  { key: '70', min: 70, max: 79.99 },
  { key: '60', min: 60, max: 69.99 },
  { key: '0', min: 0, max: 59.99 },
];

/**
 * - average: mean final grade of students who have one
 * - graded / total: students with a final grade / all students
 * - passed, pass_rate: students at or above the KKTP (null rates when there is no KKTP or nobody is graded)
 * - on_time_rate: of the work recorded as submitted / late / missing, the share handed in on time
 * - bands: number of final grades in each score band
 * - task_averages: task id → mean counted score of that task (null when nobody is graded)
 */
export function classStats(book) {
  const finals = book.students.map((s) => s.final).filter((f) => f != null);
  const passed = book.kktp == null ? null : finals.filter((f) => f >= book.kktp).length;

  const counts = { submitted: 0, late: 0, missing: 0 };
  for (const s of book.students) {
    for (const cell of Object.values(s.cells)) if (cell.status in counts) counts[cell.status] += 1;
  }
  const recorded = counts.submitted + counts.late + counts.missing;

  const taskAverages = {};
  for (const task of book.tasks) {
    const scores = book.students.map((s) => s.cells[task.id]?.effective).filter((x) => x != null);
    taskAverages[task.id] = scores.length ? round1(mean(scores)) : null;
  }

  return {
    total: book.students.length,
    graded: finals.length,
    average: finals.length ? round1(mean(finals)) : null,
    passed,
    pass_rate: passed == null || !finals.length ? null : Math.round((passed / finals.length) * 100),
    status_counts: counts,
    on_time_rate: recorded ? Math.round((counts.submitted / recorded) * 100) : null,
    bands: BANDS.map((b) => ({ ...b, count: finals.filter((f) => f >= b.min && f <= b.max).length })),
    task_averages: taskAverages,
  };
}
