import { BayDashboardTier } from 'shared';
import { getTier } from '../../src/utils/bay-dashboard.utils.js';

describe('getTier', () => {
  it.each([
    [0, BayDashboardTier.S],
    [5, BayDashboardTier.S],
    [6, BayDashboardTier.A],
    [10, BayDashboardTier.A],
    [11, BayDashboardTier.B],
    [15, BayDashboardTier.B],
    [16, BayDashboardTier.D],
    [25, BayDashboardTier.D],
    [26, BayDashboardTier.F],
    [40, BayDashboardTier.F]
  ])('gives a team with %i overdue work packages tier %s', (overdueCount, tier) => {
    expect(getTier(overdueCount)).toBe(tier);
  });
});
