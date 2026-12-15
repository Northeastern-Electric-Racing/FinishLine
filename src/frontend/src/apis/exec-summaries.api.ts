import {
  BudgetSummary,
  TeamAttendanceSeries,
  CompetitionPerformance,
  EditCompetitionPerformanceArgs,
  CompetitionDocumentsSummary,
  EditCompetitionDocumentsSummaryArgs,
  EditNewMemberSignUpsArgs,
  EditRecruitmentCycleArgs,
  MembershipSummary,
  NewMemberCalendarEvent,
  RecruitmentCycle,
  ExecutiveSummary,
  NewMemberSignUpEvent,
  VehicleDevelopmentSummary
} from 'shared';
import axios from '../utils/axios';
import { apiUrls } from '../utils/urls';
import { EditExecSummaryPayload } from '../hooks/exec-summaries.hooks';
import {
  competitionDocumentsSummaryTransformer,
  executiveSummaryTransformer,
  teamAttendanceTransformer,
  vehicleDevelopmentSummaryTransformer
} from './transformers/exec-summaries.transformer';

/**
 * Gets all the executive summaries
 *
 * @returns all the executive summaries
 */
export const getAllExecutiveSummaries = () => {
  return axios.get<ExecutiveSummary[]>(apiUrls.executiveSummaries(), {
    transformResponse: (data) => JSON.parse(data).map(executiveSummaryTransformer)
  });
};

/**
 * Gets a single executive summary
 *
 * @param id the id of the executive summary to get
 * @returns the executive summary with the given id
 */
export const getSingleExecutiveSummary = (id: string) => {
  return axios.get<ExecutiveSummary>(apiUrls.executiveSummaryById(id), {
    transformResponse: (data) => executiveSummaryTransformer(JSON.parse(data))
  });
};

/**
 * Gets the vehicle development data for an executive summary
 *
 * @param id the id of the executive summary
 * @param teamId optional id of a team to filter the projects by
 * @returns the vehicle development summary
 */
export const getVehicleDevelopmentSummary = (id: string, teamId?: string) => {
  return axios.get<VehicleDevelopmentSummary>(apiUrls.executiveSummaryVehicleDevelopment(id), {
    params: teamId ? { teamId } : undefined,
    transformResponse: (data) => vehicleDevelopmentSummaryTransformer(JSON.parse(data))
  });
};

/**
 * Gets the budget summary (budget by division) for an executive summary
 *
 * @param id the id of the executive summary
 * @param teamTypeId optional id of a team type to filter the budget down to
 * @returns the budget summary
 */
export const getBudgetSummary = (id: string, teamTypeId?: string) => {
  return axios.get<BudgetSummary>(apiUrls.executiveSummaryBudget(id), {
    params: teamTypeId ? { teamTypeId } : undefined
  });
};

/**
 * Gets weekly meeting attendance for each subteam of a team type over an executive summary's season
 *
 * @param id the id of the executive summary
 * @param teamTypeId the id of the team type whose subteams to get attendance for
 * @returns one attendance series per subteam, with week start dates as Date objects
 */
export const getTeamAttendance = (id: string, teamTypeId: string) => {
  return axios.get<TeamAttendanceSeries[]>(apiUrls.executiveSummaryTeamAttendance(id), {
    params: { teamTypeId },
    transformResponse: (data) => teamAttendanceTransformer(JSON.parse(data))
  });
};

/**
 * Gets the membership summary (key metrics) for an executive summary
 *
 * @param id the id of the executive summary
 * @param teamTypeId optional id of a team type to scope the metrics to
 * @returns the membership summary
 */
export const getMembershipSummary = (id: string, teamTypeId?: string) => {
  return axios.get<MembershipSummary>(apiUrls.executiveSummaryMembership(id), {
    params: teamTypeId ? { teamTypeId } : undefined
  });
};

/**
 * Edits an executive summary in the database
 *
 * @param id id of the executive summary
 * @param execSummaryData the edited data of the executive summary
 * @returns the updated executive summary
 */
export const editExecutiveSummary = (id: string, execSummaryData: EditExecSummaryPayload) => {
  return axios.post<ExecutiveSummary>(apiUrls.executiveSummaryEdit(id), execSummaryData, {
    transformResponse: (data) => executiveSummaryTransformer(JSON.parse(data))
  });
};

/**
 * Gets all new member events along with how many new members signed up at each
 *
 * @returns the new member sign up events, with dates as Date objects
 */
export const getNewMemberSignUpEvents = () => {
  return axios.get<NewMemberSignUpEvent[]>(apiUrls.executiveSummaryNewMemberSignUps(), {
    transformResponse: (data) =>
      (JSON.parse(data) as NewMemberSignUpEvent[]).map((event) => ({ ...event, date: new Date(event.date) }))
  });
};

/**
 * Edits a competition performance in the database.
 *
 * NOTE: a field that is undefined (omitted from the payload) is left unchanged on the server,
 * and a field that is null is cleared.
 *
 * @param competitionPerformanceId id of the competition performance to edit
 * @param competitionPerformanceData the fields to change; null clears a field, undefined leaves it unchanged
 * @returns the updated competition performance
 */
export const editCompetitionPerformance = (
  competitionPerformanceId: string,
  competitionPerformanceData: EditCompetitionPerformanceArgs
) => {
  return axios.post<CompetitionPerformance>(
    apiUrls.executiveSummaryEditCompetitionPerformance(competitionPerformanceId),
    competitionPerformanceData
  );
};

/**
 * Edits the competition documents summary of an executive summary
 *
 * @param executiveSummaryId id of the executive summary
 * @param payload the edited competition documents summary data
 * @returns the updated competition documents summary
 */
export const editCompetitionDocumentsSummary = (
  executiveSummaryId: string,
  payload: EditCompetitionDocumentsSummaryArgs
) => {
  return axios.post<CompetitionDocumentsSummary>(
    apiUrls.executiveSummaryCompetitionDocumentsSummaryEdit(executiveSummaryId),
    payload,
    { transformResponse: (data) => competitionDocumentsSummaryTransformer(JSON.parse(data)) }
  );
};

/**
 * Edits the recruitment cycle for a term of an executive summary and replaces its division counts.
 * The recruitment cycle is created if the executive summary has none for that term yet.
 *
 * NOTE: a stat that is undefined (omitted from the payload) is left unchanged on the server,
 * and a stat that is null is cleared. Division counts replace the existing ones entirely.
 *
 * @param executiveSummaryId id of the executive summary the recruitment cycle belongs to
 * @param payload the term and the edited recruitment cycle data
 * @returns the updated recruitment cycle
 */
export const editRecruitmentCycle = (executiveSummaryId: string, payload: EditRecruitmentCycleArgs) => {
  return axios.post<RecruitmentCycle>(apiUrls.executiveSummaryEditRecruitmentCycle(executiveSummaryId), payload);
};

/**
 * Gets every event on the new member calendar, including past events and events without recorded sign ups
 *
 * @returns the new member calendar events, with dates as Date objects
 */
export const getNewMemberCalendarEvents = () => {
  return axios.get<NewMemberCalendarEvent[]>(apiUrls.executiveSummaryNewMemberEvents(), {
    transformResponse: (data) =>
      (JSON.parse(data) as NewMemberCalendarEvent[]).map((event) => ({ ...event, date: new Date(event.date) }))
  });
};

/**
 * Sets the number of new member sign ups recorded for an event
 *
 * @param eventId id of the event
 * @param payload the sign up count, or null to clear it
 * @returns the edited event, with its date as a Date object
 */
export const editNewMemberSignUps = (eventId: string, payload: EditNewMemberSignUpsArgs) => {
  return axios.post<NewMemberCalendarEvent>(apiUrls.executiveSummaryEditNewMemberSignUps(eventId), payload, {
    transformResponse: (data) => {
      const event = JSON.parse(data) as NewMemberCalendarEvent;
      return { ...event, date: new Date(event.date) };
    }
  });
};
