import { GraphData } from './statistics-types.js';
import { TeamType } from './calendar-types.js';
import { TeamBase } from './team-types.js';
import { User } from './user-types.js';

export enum Competition {
  FSAE = 'FSAE',
  FHE = 'FHE'
}

export enum Term {
  FALL = 'FALL',
  SPRING = 'SPRING'
}

export enum DataSource {
  AUTO = 'AUTO',
  MANUAL = 'MANUAL'
}

export interface ExecutiveSummaryCar {
  name: string;
}

export interface ExecutiveSummary {
  executiveSummaryId: string;
  car: ExecutiveSummaryCar;
  seasonStartDate?: Date;
  seasonEndDate?: Date;
  goals: string;
  winsAndImprovements: string;
  budgetNotes: string;
  recruitmentNotes: string;
  dateCreated: Date;
  userCreated: User;
  dateDeleted?: Date;
  deletedBy?: User;
  competitionPerformances: CompetitionPerformance[];
  competitionDocumentsSummary?: CompetitionDocumentsSummary;
  recruitmentCycles: RecruitmentCycle[];
}

export interface CompetitionPerformance {
  competitionPerformanceId: string;
  executiveSummaryId: string;
  competition: Competition;
  finalPlace?: number;
  totalPointsEarned?: number;
  maxPoints?: number;
  bestStaticEvent?: string;
  worstStaticEvent?: string;
  bestDynamicEvent?: string;
  worstDynamicEvent?: string;
  accelerationTopTimeSeconds?: number;
  autocrossTopTimeSeconds?: number;
  enduranceLapsCompleted?: number;
  maxLaps?: number;
  enduranceAvgLapTimeSeconds?: number;
}

export interface CompetitionDocumentsSummary {
  competitionDocumentsSummaryId: string;
  executiveSummaryId: string;
  submittedOnTimeCount?: number;
  firstSubmissionRejectedCount?: number;
  source: DataSource;
  dateSynced?: Date;
}

export interface RecruitmentCycle {
  recruitmentCycleId: string;
  executiveSummaryId: string;
  term: Term;
  eventsHeld?: number;
  signUps?: number;
  onboarded?: number;
  activeMembers?: number;
  activeNewMembers?: number;
  retainedMembers?: number;
  divisionCounts: RecruitmentDivisionCount[];
}

export interface RecruitmentDivisionCount {
  recruitmentDivisionCountId: string;
  recruitmentCycleId: string;
  teamType: TeamType;
  newMembers?: number;
  returningMembers?: number;
  retainedMembers?: number;
}

/** The active member count for one subteam of a team type. */
export interface SubteamActiveMembers {
  teamName: string;
  activeMembers: number;
}

/**
 * The key metrics for the recruitment & membership modal. Any metric that hasn't been entered is undefined.
 * Overall (no teamTypeId) fills in the cycle metrics; a team type fills in averageAttendees, retainedMembers and subteams.
 */
export interface MembershipSummary {
  executiveSummaryId: string;
  teamTypeId?: string;
  eventsHeld?: number;
  signUps?: number;
  onboarded?: number;
  activeMembers?: number;
  activeNewMembers?: number;
  retainedMembers?: number;
  averageAttendees?: number;
  subteams?: SubteamActiveMembers[];
}

export interface CreateExecutiveSummaryArgs {
  carId: string;
  seasonStartDate?: Date;
  seasonEndDate?: Date;
  goals?: string;
  winsAndImprovements?: string;
  budgetNotes?: string;
  recruitmentNotes?: string;
}

/**
 * For edits, undefined leaves a field unchanged and null clears it.
 */
export type EditExecutiveSummaryArgs = Omit<CreateExecutiveSummaryArgs, 'carId' | 'seasonStartDate' | 'seasonEndDate'> & {
  seasonStartDate?: Date | null;
  seasonEndDate?: Date | null;
};

export interface CreateCompetitionPerformanceArgs {
  executiveSummaryId: string;
  competition: Competition;
  finalPlace?: number;
  totalPointsEarned?: number;
  maxPoints?: number;
  bestStaticEvent?: string;
  worstStaticEvent?: string;
  bestDynamicEvent?: string;
  worstDynamicEvent?: string;
  accelerationTopTimeSeconds?: number;
  autocrossTopTimeSeconds?: number;
  enduranceLapsCompleted?: number;
  maxLaps?: number;
  enduranceAvgLapTimeSeconds?: number;
}

/**
 * For edits, undefined leaves a field unchanged and null clears it.
 */
export type EditCompetitionPerformanceArgs = {
  [K in keyof Omit<CreateCompetitionPerformanceArgs, 'executiveSummaryId' | 'competition'>]?:
    | CreateCompetitionPerformanceArgs[K]
    | null;
};

export interface CreateCompetitionDocumentsSummaryArgs {
  executiveSummaryId: string;
  submittedOnTimeCount?: number;
  firstSubmissionRejectedCount?: number;
  source?: DataSource;
  dateSynced?: Date;
}

/**
 * For edits, undefined leaves a field unchanged and null clears it (source cannot be cleared).
 */
export type EditCompetitionDocumentsSummaryArgs = {
  submittedOnTimeCount?: number | null;
  firstSubmissionRejectedCount?: number | null;
  source?: DataSource;
  dateSynced?: Date | null;
};

export interface RecruitmentDivisionCountArgs {
  teamTypeId: string;
  newMembers?: number | null;
  returningMembers?: number | null;
  retainedMembers?: number | null;
}

export interface CreateRecruitmentCycleArgs {
  executiveSummaryId: string;
  term: Term;
  eventsHeld: number;
  signUps: number;
  onboarded: number;
  activeMembers: number;
  activeNewMembers?: number | null;
  retainedMembers?: number | null;
  divisionCounts: RecruitmentDivisionCountArgs[];
}

export interface EditRecruitmentCycleArgs {
  term: Term;
  eventsHeld?: number | null;
  signUps?: number | null;
  onboarded?: number | null;
  activeMembers?: number | null;
  activeNewMembers?: number | null;
  retainedMembers?: number | null;
  divisionCounts: RecruitmentDivisionCountArgs[];
}

export interface VehicleDevelopmentProjectSummary {
  wbsElementId: string;
  name: string;
  teams: TeamBase[];
  startDate: Date;
  plannedEndDate: Date;
}

export interface VehicleDevelopmentSummary {
  executiveSummaryId: string;
  projects: VehicleDevelopmentProjectSummary[];
}

export interface BudgetHighlight {
  /** stable, sibling-unique id of the project, division, team, or the synthetic unassigned bucket */
  id: string;
  label: string;
  amount: number;
}

export interface BudgetSummary {
  executiveSummaryId: string;
  budgetByDivision: GraphData;
  spentByDivision: GraphData;
  totalBudget: number;
  totalSpent: number;
  mostExpensiveDivision?: BudgetHighlight;
  mostOverbudgetDivision?: BudgetHighlight;
  overbudgetDivisions: BudgetHighlight[];
  mostOverbudgetProject?: BudgetHighlight;
  /** up to 4 projects with the largest overage, most overbudget first; empty when none are overbudget */
  mostOverbudgetProjects: BudgetHighlight[];
  /** up to 4 projects with the most spending, most expensive first; empty when nothing has been spent */
  mostExpensiveProjects: BudgetHighlight[];
  /** up to 4 divisions (or a team type's teams when filtered) with the largest overage, most overbudget first */
  mostOverbudgetDivisions: BudgetHighlight[];
  /** up to 4 divisions (or a team type's teams when filtered) with the most spending, most expensive first */
  mostExpensiveDivisions: BudgetHighlight[];
  previousCarName?: string;
  previousTotalSpent?: number;
}

export interface NewMemberSignUpEvent {
  eventId: string;
  title: string;
  date: Date;
  signUps: number;
}

/** An event on the new member calendar, whether or not its sign ups have been recorded yet. */
export interface NewMemberCalendarEvent {
  eventId: string;
  title: string;
  date: Date;
  signUps?: number;
}

export interface EditNewMemberSignUpsArgs {
  signUps?: number | null;
}

/** One week of meeting attendance for a single subteam. */
export interface TeamAttendanceWeek {
  weekStart: Date;
  attended: number;
  total: number;
  percent: number;
}

/** Weekly attendance for a single subteam, ordered by week. Weeks with no meetings are omitted. */
export interface TeamAttendanceSeries {
  teamId: string;
  teamName: string;
  weeks: TeamAttendanceWeek[];
}
