import { buildGoalWeek, computeStreak } from './goal-progress';

describe('Reading goal progress helpers', () => {
  const now = new Date('2026-12-26T12:00:00Z');

  it('counts a streak that ends today', () => {
    const days = new Set(['2026-12-24', '2026-12-25', '2026-12-26']);
    expect(computeStreak(days, now)).toBe(3);
  });

  it('keeps a streak that ends yesterday before today has a session', () => {
    const days = new Set(['2026-12-24', '2026-12-25']);
    expect(computeStreak(days, now)).toBe(2);
  });

  it('stops at a missing day', () => {
    const days = new Set(['2026-12-22', '2026-12-24', '2026-12-25', '2026-12-26']);
    expect(computeStreak(days, now)).toBe(3);
  });

  it('builds a Monday-to-Sunday week with read days and today', () => {
    const week = buildGoalWeek(new Set(['2026-12-21', '2026-12-26']), now);
    expect(week.map((day) => day.date)).toEqual([
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27',
    ]);
    expect(week[0].read).toBe(true);
    expect(week[5]).toMatchObject({ read: true, today: true });
    expect(week[1].read).toBe(false);
  });
});
