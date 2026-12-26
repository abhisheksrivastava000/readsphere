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
