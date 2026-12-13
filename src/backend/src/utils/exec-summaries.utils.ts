/*
- This file is part of NER's FinishLine and licensed under GNU AGPLv3.
- See the LICENSE file in the repository root folder for details.
 */

import { Organization, Prisma } from '@prisma/client';
import {
  BudgetHighlight,
  calculateProjectEndDate,
  calculateProjectStartDate,
  TeamAttendanceWeek,
  Term,
  User,
  wbsPipe
} from 'shared';
import prisma from '../prisma/prisma.js';
import {
  getBaseExecutiveSummaryQueryArgs,
  getBudgetProjectQueryArgs
} from '../prisma-query-args/executive-summary.query-args.js';

// rounds a dollar amount to the nearest cent so that splitting across divisions doesn't leave floating point noise
const roundToCents = (amount: number): number => Math.round(amount * 100) / 100;

// how many entries the ranked budget highlight lists hold
const RANKED_LIST_SIZE = 4;

/**
- Determines if a user is part of the organization's (non-archived) ops team, as its head, a lead, or a member.
 *
- @param user the user to authenticate
- @param organizationId the organization id to check if the user is on the ops team
- @returns whether the user is on the ops team; false if the organization has no ops team
 */
export const isUserOnOpsTeam = async (user: User, organizationId: string): Promise<boolean> => {
  const opsTeam = await prisma.team.findFirst({
    where: {
      operationsTeam: true,
      organizationId,
      dateArchived: null,
      OR: [
        { headId: user.userId },
        { leads: { some: { userId: user.userId } } },
        { members: { some: { userId: user.userId } } }
      ]
    },
    select: { teamId: true }
  });
  return opsTeam !== null;
};

/**
- Calculates the budget by division for an executive summary's car and season.
- @param organization the organization the executive summary belongs to
- @param executiveSummary the (already validated) executive summary to calculate the budget for
- @param teamTypeId optional id of a team type (division); when given, only projects with an active team of that
- type are counted and the budget is split up by that division's teams instead of by division
- @returns the budget by division, totals, and highlights
 */
export const calculateBudgetSummary = async (
  organization: Organization,
  executiveSummary: Prisma.Executive_SummaryGetPayload<ReturnType<typeof getBaseExecutiveSummaryQueryArgs>>,
  teamTypeId?: string
) => {
  const { executiveSummaryId, carId, seasonStartDate, seasonEndDate } = executiveSummary;

  const [divisions, projects] = await Promise.all([
    prisma.team_Type.findMany({ where: { organizationId: organization.organizationId }, orderBy: { name: 'asc' } }),
    prisma.project.findMany({
      where: {
        carId,
        wbsElement: { organizationId: organization.organizationId, dateDeleted: null },
        ...(teamTypeId ? { teams: { some: { teamTypeId, dateArchived: null } } } : {})
      },
      orderBy: { wbsElement: { name: 'asc' } },
      ...getBudgetProjectQueryArgs()
    })
  ]);

  // a project is in the season if its work (first work package start to last work package end) overlaps the season
  const projectsInSeason = projects.filter((project) => {
    const start = calculateProjectStartDate(project.workPackages);
    const end = calculateProjectEndDate(project.workPackages);
    if (!start || !end) return false;
    if (seasonStartDate && end < seasonStartDate) return false;
    if (seasonEndDate && start > seasonEndDate) return false;
    return true;
  });

  // each project's budget (and reimbursed spending) is split evenly across the distinct divisions of its active
  // teams so that it is never counted more than once; projects with no active team are reported as unassigned
  const UNASSIGNED_ID = 'unassigned';
  const UNASSIGNED_LABEL = 'Unassigned';
  const buckets = new Map<string, { id: string; label: string; budget: number; spent: number }>(
    divisions.map((division) => [
      division.teamTypeId,
      { id: division.teamTypeId, label: division.name, budget: 0, spent: 0 }
    ])
  );
  const unassigned = { id: UNASSIGNED_ID, label: UNASSIGNED_LABEL, budget: 0, spent: 0 };
  const teamBuckets = new Map<string, { id: string; label: string; budget: number; spent: number }>();
  let mostOverbudgetProject: BudgetHighlight | undefined;
  const projectEntries: { id: string; label: string; overage: number; spent: number }[] = [];
  projectsInSeason.forEach((project) => {
    // spending is charged to the project itself or to any of its work packages
    // reimbursement product costs are stored in cents
    const reasons = [
      ...project.wbsElement.reimbursementProductReasons,
      ...project.workPackages.flatMap((wp) => wp.wbsElement.reimbursementProductReasons)
    ];
    const spent = reasons.reduce((sum, reason) => sum + (reason.reimbursementProduct?.cost ?? 0), 0) / 100;

    const divisionIds = new Set<string>();
    project.teams.forEach((team) => {
      if (!team.dateArchived && team.teamTypeId && buckets.has(team.teamTypeId)) {
        divisionIds.add(team.teamTypeId);
      }
    });

    // when filtering to one division, split it up by that division's individual teams instead; the division's share
    // is the project's budget split across all of its distinct divisions, then split across that division's teams
    if (teamTypeId) {
      const typeTeams = project.teams.filter((team) => !team.dateArchived && team.teamTypeId === teamTypeId);
      const divisionCount = Math.max(divisionIds.size, 1);
      typeTeams.forEach((team) => {
        const bucket = teamBuckets.get(team.teamId) ?? { id: team.teamId, label: team.teamName, budget: 0, spent: 0 };
        bucket.budget += project.budget / divisionCount / typeTeams.length;
        bucket.spent += spent / divisionCount / typeTeams.length;
        teamBuckets.set(team.teamId, bucket);
      });

      const scaledSpent = spent / divisionCount / typeTeams.length;
      const scaledBudget = project.budget / divisionCount / typeTeams.length;
      const projectOverage = roundToCents(scaledSpent - scaledBudget);
      if (projectOverage > (mostOverbudgetProject?.amount ?? 0)) {
        mostOverbudgetProject = {
          id: project.projectId,
          label: `${wbsPipe(project.wbsElement)} - ${project.wbsElement.name}`,
          amount: projectOverage
        };
      }
      projectEntries.push({
        id: project.projectId,
        label: `${wbsPipe(project.wbsElement)} - ${project.wbsElement.name}`,
        overage: projectOverage,
        spent: roundToCents(scaledSpent)
      });
      return;
    }

    const projectOverage = roundToCents(spent - project.budget);
    if (projectOverage > (mostOverbudgetProject?.amount ?? 0)) {
      mostOverbudgetProject = {
        id: project.projectId,
        label: `${wbsPipe(project.wbsElement)} - ${project.wbsElement.name}`,
        amount: projectOverage
      };
    }
    projectEntries.push({
      id: project.projectId,
      label: `${wbsPipe(project.wbsElement)} - ${project.wbsElement.name}`,
      overage: projectOverage,
      spent: roundToCents(spent)
    });

    const targets = divisionIds.size === 0 ? [unassigned] : [...divisionIds].map((id) => buckets.get(id)!);
    targets.forEach((bucket) => {
      bucket.budget += project.budget / targets.length;
      bucket.spent += spent / targets.length;
    });
  });

  // ranked project lists; the sorts are stable so ties keep the project name order
  const mostOverbudgetProjects: BudgetHighlight[] = projectEntries
    .filter((p) => p.overage > 0)
    .sort((a, b) => b.overage - a.overage)
    .slice(0, RANKED_LIST_SIZE)
    .map(({ id, label, overage }) => ({ id, label, amount: overage }));
  const mostExpensiveProjects: BudgetHighlight[] = projectEntries
    .filter((p) => p.spent > 0)
    .sort((a, b) => b.spent - a.spent)
    .slice(0, RANKED_LIST_SIZE)
    .map(({ id, label, spent }) => ({ id, label, amount: spent }));

  // when filtering to one division, report that division's teams (ordered by name) instead of the divisions
  const allBuckets = teamTypeId
    ? [...teamBuckets.values()].sort((a, b) => a.label.localeCompare(b.label))
    : [...buckets.values()];
  if (!teamTypeId && (unassigned.budget > 0 || unassigned.spent > 0)) allBuckets.push(unassigned);

  const budgetByDivision = {
    tipLabel: 'Dollars',
    values: allBuckets.map(({ label, budget }) => ({ label, value: roundToCents(budget) }))
  };
  const spentByDivision = {
    tipLabel: 'Dollars',
    values: allBuckets.map(({ label, spent }) => ({ label, value: roundToCents(spent) }))
  };

  // strict comparisons so that ties go to the first bucket (divisions are ordered by name)
  let mostExpensiveDivision: BudgetHighlight | undefined;
  let mostOverbudgetDivision: BudgetHighlight | undefined;
  const overbudgetDivisions: BudgetHighlight[] = [];
  const expensiveDivisions: BudgetHighlight[] = [];
  allBuckets.forEach(({ id, label, budget, spent }) => {
    const roundedSpent = roundToCents(spent);
    const overage = roundToCents(spent - budget);
    if (roundedSpent > (mostExpensiveDivision?.amount ?? 0)) {
      mostExpensiveDivision = { id, label, amount: roundedSpent };
    }
    if (overage > (mostOverbudgetDivision?.amount ?? 0)) {
      mostOverbudgetDivision = { id, label, amount: overage };
    }
    if (overage > 0) overbudgetDivisions.push({ id, label, amount: overage });
    if (roundedSpent > 0) expensiveDivisions.push({ id, label, amount: roundedSpent });
  });
  // most overbudget / most expensive first; the sorts are stable so ties keep the division name order
  overbudgetDivisions.sort((a, b) => b.amount - a.amount);
  expensiveDivisions.sort((a, b) => b.amount - a.amount);
  const mostOverbudgetDivisions = overbudgetDivisions.slice(0, RANKED_LIST_SIZE);
  const mostExpensiveDivisions = expensiveDivisions.slice(0, RANKED_LIST_SIZE);

  const totalBudget = roundToCents(allBuckets.reduce((sum, { budget }) => sum + budget, 0));
  const totalSpent = roundToCents(allBuckets.reduce((sum, { spent }) => sum + spent, 0));

  return {
    executiveSummaryId,
    budgetByDivision,
    spentByDivision,
    totalBudget,
    totalSpent,
    mostExpensiveDivision,
    mostOverbudgetDivision,
    overbudgetDivisions,
    mostOverbudgetProject,
    mostOverbudgetProjects,
    mostExpensiveProjects,
    mostOverbudgetDivisions,
    mostExpensiveDivisions
  };
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Gets the start of the week (Sunday, 00:00 UTC) that a date falls in.
 *
 * @param date the date to bucket
 * @returns the Sunday at 00:00 UTC on or before the date
 */
export const getWeekStart = (date: Date): Date => {
  const startOfDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return new Date(startOfDay - date.getUTCDay() * MS_PER_DAY);
};

/**
 * Buckets meetings into weeks. Each meeting contributes its attendee count and the
 * expected attendee total, so a week with several meetings sums them. Weeks without
 * meetings are omitted.
 *
 * @param meetings the meetings, each with the date it happened and how many attended
 * @param totalExpected the number of members expected at each meeting
 * @returns one entry per week that had a meeting, oldest first
 */
export const buildWeeklyAttendance = (
  meetings: { date: Date; attended: number }[],
  totalExpected: number
): TeamAttendanceWeek[] => {
  const byWeek = new Map<number, { attended: number; total: number }>();
  for (const meeting of meetings) {
    const key = getWeekStart(meeting.date).getTime();
    const week = byWeek.get(key) ?? { attended: 0, total: 0 };
    week.attended += meeting.attended;
    week.total += totalExpected;
    byWeek.set(key, week);
  }

  return [...byWeek.entries()]
    .sort(([a], [b]) => a - b)
    .map(([weekStart, { attended, total }]) => ({
      weekStart: new Date(weekStart),
      attended,
      total,
      percent: total === 0 ? 0 : Math.round((attended / total) * 1000) / 10
    }));
};

// Events from August onward belong to the fall term, earlier ones to the spring term.
const FALL_START_MONTH = 7;

/** The term an event date falls in; mirrors the frontend's grouping of new member events into recruitment cycles. */
export const getTermOfDate = (date: Date): Term => (date.getUTCMonth() >= FALL_START_MONTH ? Term.FALL : Term.SPRING);

/**
 * Whether a date's calendar day falls inside a season. Both season bounds are inclusive and a missing bound is open.
 * @param date the date to check
 * @param seasonStartDate start of the season, stored as a UTC-midnight date-only value, if set
 * @param seasonEndDate end of the season, stored as a UTC-midnight date-only value, if set
 */
export const isDateInSeason = (date: Date, seasonStartDate: Date | null, seasonEndDate: Date | null): boolean => {
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  if (seasonStartDate && day < seasonStartDate.getTime()) return false;
  if (seasonEndDate && day > seasonEndDate.getTime()) return false;
  return true;
};
