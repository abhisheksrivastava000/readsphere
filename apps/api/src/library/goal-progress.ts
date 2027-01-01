export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function computeStreak(days: Set<string>, now = new Date()): number {
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (!days.has(utcDay(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (days.has(utcDay(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export type ReadingStatsDay = { date: string; minutes: number; pages: number; books: number };

export function buildReadingStats(
  sessions: { amount: number; unit: string; createdAt: Date }[],
  now = new Date(),
) {
  const totals = { minutes: 0, pages: 0, books: 0 };
  const byDay = new Map<string, ReadingStatsDay>();
  for (const session of sessions) {
    const unit = session.unit as keyof typeof totals;
    if (!(unit in totals)) continue;
    totals[unit] += session.amount;
    const date = utcDay(session.createdAt);
    const day = byDay.get(date) ?? { date, minutes: 0, pages: 0, books: 0 };
    day[unit] += session.amount;
    byDay.set(date, day);
  }
  const daily: ReadingStatsDay[] = [];
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  cursor.setUTCDate(cursor.getUTCDate() - 29);
  for (let index = 0; index < 30; index += 1) {
    const date = utcDay(cursor);
    daily.push(byDay.get(date) ?? { date, minutes: 0, pages: 0, books: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  const days = new Set(byDay.keys());
  return { totals, daily, activeDays: days.size, streak: computeStreak(days, now), week: buildGoalWeek(days, now) };
}

export type GoalWeekDay = { date: string; label: string; read: boolean; today: boolean };

export function buildGoalWeek(days: Set<string>, now = new Date()): GoalWeekDay[] {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const weekday = today.getUTCDay();
  const offset = weekday === 0 ? -6 : 1 - weekday;
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() + offset);
  const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return labels.map((label, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    const key = utcDay(date);
    return { date: key, label, read: days.has(key), today: key === utcDay(today) };
  });
}
