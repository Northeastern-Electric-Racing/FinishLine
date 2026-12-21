/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Organization, Prisma } from '@prisma/client';
import {
  calculateProjectEndDate,
  calculateProjectStartDate,
  EditCompetitionDocumentsSummaryArgs,
  isAdmin,
  MembershipSummary,
  NewMemberCalendarEvent,
  NewMemberSignUpEvent,
  notGuest,
  RecruitmentDivisionCountArgs,
  TeamAttendanceSeries,
  Term,
  User
} from 'shared';
import prisma from '../prisma/prisma.js';
import {
  AccessDeniedException,
  DeletedException,
  HttpException,
  InvalidOrganizationException,
  NotFoundException
} from '../utils/errors.utils.js';
import { visibleEventTypeWhere } from '../utils/calendar.utils.js';
import { userHasPermission } from '../utils/users.utils.js';
import { getUserQueryArgs } from '../prisma-query-args/user.query-args.js';
import {
  buildWeeklyAttendance,
  calculateBudgetSummary,
  getTermOfDate,
  isDateInSeason,
  isUserOnOpsTeam
} from '../utils/exec-summaries.utils.js';
import {
  getBaseCompetitionDocumentsSummaryQueryArgs,
  getBaseCompetitionPerformanceQueryArgs,
  getBaseExecutiveSummaryQueryArgs,
  getBaseRecruitmentCycleQueryArgs,
  getBaseRecruitmentDivisionCountQueryArgs,
  getVehicleDevelopmentProjectQueryArgs
} from '../prisma-query-args/executive-summary.query-args.js';
import {
  competitionDocumentsSummaryTransformer,
  executiveSummaryTransformer,
  vehicleDevelopmentSummaryTransformer,
  competitionPerformanceTransformer,
  recruitmentCycleTransformer
} from '../transformers/executive-summary.transformer.js';

export default class ExecSummaryServices {
  /**
   * Edits an existing executive summary.
   * @param submitter the user editing the executive summary
   * @param organization the organization the executive summary belongs to
   * @param goals the updated goals
   * @param winsAndImprovements the updated wins and improvements
   * @param budgetNotes the updated budget notes
   * @param recruitmentNotes the updated recruitment notes
   * @param seasonStartDate the updated season start date, null to clear it, or undefined to leave it unchanged
   * @param seasonEndDate the updated season end date, null to clear it, or undefined to leave it unchanged
   * @param executiveSummaryId the id of the executive summary being edited
   * @returns the updated executive summary
   * @throws AccessDeniedException if the submitter is not an admin and not on the ops team
   * @throws NotFoundException if the executive summary does not exist
   * @throws InvalidOrganizationException if the executive summary belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   * @throws HttpException if the resolved season end date is before the resolved season start date
   */
  static async editExecutiveSummary(
    submitter: User,
    organization: Organization,
    goals: string,
    winsAndImprovements: string,
    budgetNotes: string,
    recruitmentNotes: string,
    seasonStartDate: Date | null | undefined,
    seasonEndDate: Date | null | undefined,
    executiveSummaryId: string
  ) {
    const isAdminUser = await userHasPermission(submitter.userId, organization.organizationId, isAdmin);

    if (!isAdminUser && !(await isUserOnOpsTeam(submitter, organization.organizationId))) {
      throw new AccessDeniedException('edit an executive summary');
    }

    const currentExecutiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      ...getBaseExecutiveSummaryQueryArgs()
    });

    if (!currentExecutiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }

    if (currentExecutiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }

    if (currentExecutiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    // Compare the dates as they will be after the update (undefined keeps the stored date, null clears it)
    // so this still catches a bad ordering even if only one of the two dates is being changed.
    const resolvedStartDate = seasonStartDate === undefined ? currentExecutiveSummary.seasonStartDate : seasonStartDate;
    const resolvedEndDate = seasonEndDate === undefined ? currentExecutiveSummary.seasonEndDate : seasonEndDate;

    if (resolvedStartDate && resolvedEndDate && resolvedEndDate < resolvedStartDate) {
      throw new HttpException(400, 'Season end date cannot be before season start date');
    }

    const updatedExecutiveSummary = await prisma.executive_Summary.update({
      where: { executiveSummaryId },
      data: {
        goals,
        winsAndImprovements,
        budgetNotes,
        recruitmentNotes,
        seasonStartDate,
        seasonEndDate
      },
      select: {
        ...getBaseExecutiveSummaryQueryArgs().select,
        goals: true,
        winsAndImprovements: true,
        budgetNotes: true,
        recruitmentNotes: true,
        userCreated: getUserQueryArgs(organization.organizationId),
        deletedBy: getUserQueryArgs(organization.organizationId),
        competitionPerformances: getBaseCompetitionPerformanceQueryArgs(),
        competitionDocumentsSummary: getBaseCompetitionDocumentsSummaryQueryArgs(),
        recruitmentCycles: {
          orderBy: { term: 'asc' },
          select: {
            ...getBaseRecruitmentCycleQueryArgs().select,
            divisionCounts: getBaseRecruitmentDivisionCountQueryArgs()
          }
        }
      }
    });

    return executiveSummaryTransformer(updatedExecutiveSummary);
  }

  /**
   * Edits the competition documents summary of an executive summary. Fields that are undefined are left unchanged and
   * the nullable fields (counts and date synced) can be cleared by passing null.
   * @param submitter the user editing the competition documents summary
   * @param organization the organization the executive summary belongs to
   * @param executiveSummaryId the id of the executive summary that owns the competition documents summary
   * @param args the fields to update
   * @returns the updated competition documents summary
   * @throws AccessDeniedException if the submitter is not an admin and not on the ops team
   * @throws NotFoundException if the executive summary or its competition documents summary does not exist
   * @throws InvalidOrganizationException if the executive summary belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   */
  static async editCompetitionDocumentsSummary(
    submitter: User,
    organization: Organization,
    executiveSummaryId: string,
    { submittedOnTimeCount, firstSubmissionRejectedCount, source, dateSynced }: EditCompetitionDocumentsSummaryArgs
  ) {
    const isAdminUser = await userHasPermission(submitter.userId, organization.organizationId, isAdmin);

    if (!isAdminUser) {
      let isOpsTeamMember = false;
      try {
        isOpsTeamMember = await isUserOnOpsTeam(submitter, organization.organizationId);
      } catch {
        // Ops team may not exist yet
      }
      if (!isOpsTeamMember) throw new AccessDeniedException('edit a competition documents summary');
    }

    const currentExecutiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      select: {
        ...getBaseExecutiveSummaryQueryArgs().select,
        competitionDocumentsSummary: getBaseCompetitionDocumentsSummaryQueryArgs()
      }
    });

    if (!currentExecutiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }

    if (currentExecutiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }

    if (currentExecutiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    if (!currentExecutiveSummary.competitionDocumentsSummary) {
      throw new NotFoundException('Competition Documents Summary', executiveSummaryId);
    }

    if (
      submittedOnTimeCount !== undefined &&
      submittedOnTimeCount !== null &&
      (!Number.isInteger(submittedOnTimeCount) || submittedOnTimeCount < 0)
    ) {
      throw new HttpException(400, 'Submitted on time count must be a non-negative integer');
    }

    if (
      firstSubmissionRejectedCount !== undefined &&
      firstSubmissionRejectedCount !== null &&
      (!Number.isInteger(firstSubmissionRejectedCount) || firstSubmissionRejectedCount < 0)
    ) {
      throw new HttpException(400, 'First submission rejected count must be a non-negative integer');
    }

    const updatedCompetitionDocumentsSummary = await prisma.competition_Documents_Summary.update({
      where: { executiveSummaryId },
      data: { submittedOnTimeCount, firstSubmissionRejectedCount, source, dateSynced },
      ...getBaseCompetitionDocumentsSummaryQueryArgs()
    });

    return competitionDocumentsSummaryTransformer(updatedCompetitionDocumentsSummary);
  }

  /**
   * Gets a single executive summary by id.
   * @param organization the organization the executive summary belongs to
   * @param executiveSummaryId the id of the executive summary to retrieve
   * @param viewer the user requesting the executive summary
   * @returns the requested executive summary
   * @throws AccessDeniedException if the viewer is a guest
   * @throws NotFoundException if the executive summary does not exist
   * @throws InvalidOrganizationException if the executive summary belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   */
  static async getSingleExecutiveSummary(organization: Organization, executiveSummaryId: string, viewer: User) {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view executive summaries');
    }

    const executiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      select: {
        ...getBaseExecutiveSummaryQueryArgs().select,
        goals: true,
        winsAndImprovements: true,
        budgetNotes: true,
        recruitmentNotes: true,
        userCreated: getUserQueryArgs(organization.organizationId),
        deletedBy: getUserQueryArgs(organization.organizationId),
        competitionPerformances: getBaseCompetitionPerformanceQueryArgs(),
        competitionDocumentsSummary: getBaseCompetitionDocumentsSummaryQueryArgs(),
        recruitmentCycles: {
          orderBy: { term: 'asc' },
          select: {
            ...getBaseRecruitmentCycleQueryArgs().select,
            divisionCounts: getBaseRecruitmentDivisionCountQueryArgs()
          }
        }
      }
    });

    if (!executiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }
    if (executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }
    if (executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    return executiveSummaryTransformer(executiveSummary);
  }

  /**
   * Gets weekly meeting attendance for each subteam of a team type over an executive summary's season.
   * Meetings are bucketed by the week (Sunday start, UTC) of their close time, falling back to open time.
   * A subteam's expected attendance is its current member count (head, leads, and members, without duplicates).
   *
   * @param organization the organization the executive summary belongs to
   * @param executiveSummaryId the executive summary whose season bounds the meetings; a missing start or end date leaves that side open
   * @param teamTypeId the team type whose subteams to get attendance for
   * @param viewer the user making the request
   * @returns one series per non-archived subteam of the team type; a subteam with no meetings has an empty series
   * @throws AccessDeniedException if the viewer is a guest
   * @throws NotFoundException if the executive summary or team type does not exist
   * @throws InvalidOrganizationException if the executive summary or team type belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   */
  static async getTeamAttendanceByWeek(
    organization: Organization,
    executiveSummaryId: string,
    teamTypeId: string,
    viewer: User
  ): Promise<TeamAttendanceSeries[]> {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view meeting attendance');
    }

    const executiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      ...getBaseExecutiveSummaryQueryArgs()
    });
    if (!executiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }
    if (executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }
    if (executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    const teamType = await prisma.team_Type.findUnique({ where: { teamTypeId } });
    if (!teamType) {
      throw new NotFoundException('Team Type', teamTypeId);
    }
    if (teamType.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Team Type');
    }

    const { seasonStartDate, seasonEndDate } = executiveSummary;
    // the end date is a calendar date, so the bound is exclusive of the following day to include the whole last day
    const seasonEndExclusive = seasonEndDate ? new Date(seasonEndDate.getTime() + 24 * 60 * 60 * 1000) : undefined;

    const teams = await prisma.team.findMany({
      where: { teamTypeId, organizationId: organization.organizationId, dateArchived: null },
      orderBy: { teamName: 'asc' },
      select: {
        teamId: true,
        teamName: true,
        headId: true,
        leads: { select: { userId: true } },
        members: { select: { userId: true } },
        meetingAttendances: {
          where: {
            OR: [
              { closedAt: { not: null, gte: seasonStartDate ?? undefined, lt: seasonEndExclusive } },
              { closedAt: null, openedAt: { gte: seasonStartDate ?? undefined, lt: seasonEndExclusive } }
            ]
          },
          select: { openedAt: true, closedAt: true, _count: { select: { attendees: true } } }
        }
      }
    });

    return teams.map((team) => {
      const totalExpected = new Set([team.headId, ...team.leads.map((u) => u.userId), ...team.members.map((u) => u.userId)])
        .size;
      const meetings = team.meetingAttendances.map((meeting) => ({
        date: meeting.closedAt ?? meeting.openedAt,
        attended: meeting._count.attendees
      }));
      return { teamId: team.teamId, teamName: team.teamName, weeks: buildWeeklyAttendance(meetings, totalExpected) };
    });
  }

  /**
   * Gets every event on a new member calendar that has a recorded new member sign up count
   *
   * @param organization the organization to get the events for
   * @param viewer the user making the request
   * @returns the events with their sign up counts, oldest first
   */
  static async getNewMemberSignUpEvents(organization: Organization, viewer: User): Promise<NewMemberSignUpEvent[]> {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view new member sign ups');
    }

    const events = await prisma.event.findMany({
      where: {
        dateDeleted: null,
        newMemberSignUps: { not: null },
        eventType: {
          ...(await visibleEventTypeWhere(viewer, organization.organizationId)),
          calendars: {
            some: { isNewMemberCalendar: true, dateDeleted: null, organizationId: organization.organizationId }
          }
        }
      },
      select: {
        eventId: true,
        title: true,
        newMemberSignUps: true,
        initialDateScheduled: true,
        dateCreated: true,
        scheduledTimes: { select: { startTime: true }, orderBy: { startTime: 'asc' }, take: 1 }
      }
    });

    return events
      .map((event) => ({
        eventId: event.eventId,
        title: event.title,
        date: event.scheduledTimes[0]?.startTime ?? event.initialDateScheduled ?? event.dateCreated,
        signUps: event.newMemberSignUps ?? 0
      }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  /**
   * Gets every event on the new member calendar, including past events and events whose
   * sign ups have not been recorded yet.
   * @param organization the organization to get events for
   * @param viewer the user making the request
   * @returns the events with their sign up counts (undefined if not recorded), oldest first
   * @throws AccessDeniedException if the viewer is a guest
   */
  static async getNewMemberCalendarEvents(organization: Organization, viewer: User): Promise<NewMemberCalendarEvent[]> {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view new member events');
    }

    return ExecSummaryServices.findNewMemberCalendarEvents(
      organization.organizationId,
      await visibleEventTypeWhere(viewer, organization.organizationId)
    );
  }

  /**
   * Finds every non-deleted event on the organization's new member calendar, oldest first.
   * @param organizationId the organization to find events for
   * @param visibleEventTypes for events shown to a user, visibleEventTypeWhere for them. Internal sign up totals omit it
   * so lead calendar events still count
   */
  private static async findNewMemberCalendarEvents(
    organizationId: string,
    visibleEventTypes: Prisma.Event_TypeWhereInput = {}
  ): Promise<NewMemberCalendarEvent[]> {
    const events = await prisma.event.findMany({
      where: {
        dateDeleted: null,
        eventType: {
          ...visibleEventTypes,
          calendars: {
            some: { isNewMemberCalendar: true, dateDeleted: null, organizationId }
          }
        }
      },
      select: {
        eventId: true,
        title: true,
        newMemberSignUps: true,
        initialDateScheduled: true,
        dateCreated: true,
        scheduledTimes: { select: { startTime: true }, orderBy: { startTime: 'asc' }, take: 1 }
      }
    });

    return events
      .map((event) => ({
        eventId: event.eventId,
        title: event.title,
        date: event.scheduledTimes[0]?.startTime ?? event.initialDateScheduled ?? event.dateCreated,
        signUps: event.newMemberSignUps ?? undefined
      }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  /**
   * Sets the number of new member sign ups recorded for an event on the new member calendar.
   * @param submitter the user editing the sign ups
   * @param organization the organization the event belongs to
   * @param eventId the id of the event
   * @param signUps the number of sign ups, null to clear it, or undefined to leave it unchanged
   * @returns the edited event
   * @throws AccessDeniedException if the submitter is not an admin and not on the ops team
   * @throws NotFoundException if the event does not exist
   * @throws InvalidOrganizationException if the event belongs to a different organization
   * @throws DeletedException if the event has been deleted
   * @throws HttpException if the event is not on the new member calendar
   */
  static async editNewMemberSignUps(
    submitter: User,
    organization: Organization,
    eventId: string,
    signUps: number | null | undefined
  ): Promise<NewMemberCalendarEvent> {
    const isAdminUser = await userHasPermission(submitter.userId, organization.organizationId, isAdmin);

    if (!isAdminUser) {
      let isOpsTeamMember = false;
      try {
        isOpsTeamMember = await isUserOnOpsTeam(submitter, organization.organizationId);
      } catch {
        // Ops team may not exist yet
      }
      if (!isOpsTeamMember) throw new AccessDeniedException('edit new member sign ups');
    }

    const event = await prisma.event.findUnique({
      where: { eventId },
      select: {
        dateDeleted: true,
        eventType: {
          select: {
            organizationId: true,
            calendars: { where: { isNewMemberCalendar: true, dateDeleted: null }, select: { calendarId: true } }
          }
        }
      }
    });
    if (!event) throw new NotFoundException('Event', eventId);
    if (event.eventType.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Event');
    if (event.dateDeleted) throw new DeletedException('Event', eventId);
    if (event.eventType.calendars.length === 0) {
      throw new HttpException(400, 'Sign ups can only be recorded for events on the new member calendar');
    }

    // Prisma skips undefined fields, so an undefined signUps leaves the stored value unchanged
    const updated = await prisma.event.update({
      where: { eventId },
      data: { newMemberSignUps: signUps },
      select: {
        eventId: true,
        title: true,
        newMemberSignUps: true,
        initialDateScheduled: true,
        dateCreated: true,
        scheduledTimes: { select: { startTime: true }, orderBy: { startTime: 'asc' }, take: 1 }
      }
    });

    const date = updated.scheduledTimes[0]?.startTime ?? updated.initialDateScheduled ?? updated.dateCreated;

    // the cycle's stored sign up total is an aggregate of its events, so keep it in step with the edit
    if (signUps !== undefined) await ExecSummaryServices.syncRecruitmentCycleSignUps(organization.organizationId, date);

    return {
      eventId: updated.eventId,
      title: updated.title,
      date,
      signUps: updated.newMemberSignUps ?? undefined
    };
  }

  /**
   * Recomputes the stored sign up total of every recruitment cycle an event date counts toward: the cycles of the
   * date's term whose season contains it. A cycle's total is the sum of the sign ups of its events that have already
   * happened, matching what the edit recruitment cycle form derives.
   * @param organizationId the organization the event belongs to
   * @param eventDate the date of the event whose sign ups changed
   */
  private static async syncRecruitmentCycleSignUps(organizationId: string, eventDate: Date) {
    const term = getTermOfDate(eventDate);
    const cycles = await prisma.recruitment_Cycle.findMany({
      where: {
        term,
        executiveSummary: { dateDeleted: null, car: { wbsElement: { organizationId } } }
      },
      select: {
        recruitmentCycleId: true,
        executiveSummary: { select: { seasonStartDate: true, seasonEndDate: true } }
      }
    });
    const affected = cycles.filter(({ executiveSummary }) =>
      isDateInSeason(eventDate, executiveSummary.seasonStartDate, executiveSummary.seasonEndDate)
    );
    if (affected.length === 0) return;

    const events = await ExecSummaryServices.findNewMemberCalendarEvents(organizationId);
    const now = Date.now();
    await prisma.$transaction(
      affected.map(({ recruitmentCycleId, executiveSummary }) => {
        const heldEvents = events.filter(
          (event) =>
            getTermOfDate(event.date) === term &&
            isDateInSeason(event.date, executiveSummary.seasonStartDate, executiveSummary.seasonEndDate) &&
            event.date.getTime() <= now
        );
        // leave sign ups unset while any held event is unrecorded, rather than reporting a misleadingly low total
        const signUps = heldEvents.some((event) => event.signUps === undefined || event.signUps === null)
          ? null
          : heldEvents.reduce((sum, event) => sum + (event.signUps ?? 0), 0);
        return prisma.recruitment_Cycle.update({ where: { recruitmentCycleId }, data: { signUps } });
      })
    );
  }

  static async getAllExecutiveSummaries(organization: Organization, viewer: User) {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view executive summaries');
    }

    const executiveSummaries = await prisma.executive_Summary.findMany({
      where: { car: { wbsElement: { organizationId: organization.organizationId, dateDeleted: null } }, dateDeleted: null },
      select: {
        ...getBaseExecutiveSummaryQueryArgs().select,
        goals: true,
        winsAndImprovements: true,
        budgetNotes: true,
        recruitmentNotes: true,
        userCreated: getUserQueryArgs(organization.organizationId),
        deletedBy: getUserQueryArgs(organization.organizationId),
        competitionPerformances: getBaseCompetitionPerformanceQueryArgs(),
        competitionDocumentsSummary: getBaseCompetitionDocumentsSummaryQueryArgs(),
        recruitmentCycles: {
          orderBy: { term: 'asc' },
          select: {
            ...getBaseRecruitmentCycleQueryArgs().select,
            divisionCounts: getBaseRecruitmentDivisionCountQueryArgs()
          }
        }
      }
    });

    return executiveSummaries.map(executiveSummaryTransformer);
  }

  /**
   * Gets the vehicle development data (projects over time) for an executive summary's season.
   * @param organization the organization the executive summary belongs to
   * @param executiveSummaryId the id of the executive summary
   * @param viewer the user requesting the data
   * @param teamId optional team id; when provided only that team's projects are returned
   * @returns the projects overlapping the executive summary's season, with their teams and dates
   * @throws AccessDeniedException if the viewer is a guest
   * @throws NotFoundException if the executive summary does not exist
   * @throws InvalidOrganizationException if the executive summary belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   * @throws NotFoundException if the team id is provided and the team does not exist
   * @throws InvalidOrganizationException if the team belongs to a different organization
   */
  static async getVehicleDevelopmentSummary(
    organization: Organization,
    executiveSummaryId: string,
    viewer: User,
    teamId?: string
  ) {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view executive summaries');
    }

    const executiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      ...getBaseExecutiveSummaryQueryArgs()
    });

    if (!executiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }
    if (executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }
    if (executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    if (teamId) {
      const team = await prisma.team.findUnique({ where: { teamId } });
      if (!team) {
        throw new NotFoundException('Team', teamId);
      }
      if (team.organizationId !== organization.organizationId) {
        throw new InvalidOrganizationException('Team');
      }
    }

    const { carId, seasonStartDate, seasonEndDate } = executiveSummary;

    const projects = await prisma.project.findMany({
      where: {
        carId,
        wbsElement: { organizationId: organization.organizationId, dateDeleted: null },
        ...(teamId ? { teams: { some: { teamId } } } : {})
      },
      ...getVehicleDevelopmentProjectQueryArgs()
    });

    const projectsInSeason = projects.filter((project) => {
      const start = calculateProjectStartDate(project.workPackages);
      const end = calculateProjectEndDate(project.workPackages);
      if (!start || !end) return false;
      if (seasonStartDate && end < seasonStartDate) return false;
      if (seasonEndDate && start > seasonEndDate) return false;
      return true;
    });

    return vehicleDevelopmentSummaryTransformer(executiveSummaryId, projectsInSeason);
  }

  /**
   * Gets the budget by division for an executive summary's season.
   * @param organization the organization the executive summary belongs to
   * @param executiveSummaryId the id of the executive summary
   * @param viewer the user requesting the data
   * @param teamTypeId optional id of a team type (division) to filter the budget down to
   * @returns the total project budget per division for the executive summary's car and season, plus the total spent
   * on the previous car's season (if any) for comparison
   * @throws AccessDeniedException if the viewer is a guest
   * @throws NotFoundException if the executive summary does not exist
   * @throws InvalidOrganizationException if the executive summary belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   */
  static async getBudgetSummary(organization: Organization, executiveSummaryId: string, viewer: User, teamTypeId?: string) {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view executive summaries');
    }

    const executiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      ...getBaseExecutiveSummaryQueryArgs()
    });

    if (!executiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }
    if (executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }
    if (executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    if (teamTypeId) {
      const teamType = await prisma.team_Type.findUnique({ where: { teamTypeId } });
      if (!teamType) {
        throw new NotFoundException('Team Type', teamTypeId);
      }
      if (teamType.organizationId !== organization.organizationId) {
        throw new InvalidOrganizationException('Team Type');
      }
    }

    const budget = await calculateBudgetSummary(organization, executiveSummary, teamTypeId);

    // the previous car is the most recent other executive summary whose season started before this one
    const previousExecutiveSummary = executiveSummary.seasonStartDate
      ? await prisma.executive_Summary.findFirst({
          where: {
            executiveSummaryId: { not: executiveSummaryId },
            dateDeleted: null,
            car: { wbsElement: { organizationId: organization.organizationId, dateDeleted: null } },
            seasonStartDate: { lt: executiveSummary.seasonStartDate }
          },
          orderBy: { seasonStartDate: 'desc' },
          ...getBaseExecutiveSummaryQueryArgs()
        })
      : null;

    const previousBudget = previousExecutiveSummary
      ? await calculateBudgetSummary(organization, previousExecutiveSummary, teamTypeId)
      : undefined;

    return {
      ...budget,
      previousCarName: previousExecutiveSummary?.car.wbsElement.name,
      previousTotalSpent: previousBudget?.totalSpent
    };
  }

  /**
   * Gets the key metrics for the recruitment & membership modal. Metrics are totaled across every term of the season,
   * and a metric that hasn't been entered in any term is undefined rather than 0.
   * Without a team type this returns the overall cycle metrics. With a team type it returns that team type's average
   * meeting attendance, retained members, and the active member count of each of its subteams.
   * @param organization the organization the executive summary belongs to
   * @param executiveSummaryId the id of the executive summary (season) to get metrics for
   * @param viewer the user requesting the summary
   * @param teamTypeId optional id of a team type to scope the metrics to
   * @returns the membership summary
   * @throws AccessDeniedException if the viewer is a guest
   * @throws NotFoundException if the executive summary or team type does not exist
   * @throws InvalidOrganizationException if the executive summary or team type belongs to a different organization
   * @throws DeletedException if the executive summary has been deleted
   */
  static async getMembershipSummary(
    organization: Organization,
    executiveSummaryId: string,
    viewer: User,
    teamTypeId?: string
  ): Promise<MembershipSummary> {
    const hasPermission = await userHasPermission(viewer.userId, organization.organizationId, notGuest);
    if (!hasPermission) {
      throw new AccessDeniedException('Only members can view executive summaries');
    }

    const executiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      select: {
        ...getBaseExecutiveSummaryQueryArgs().select,
        recruitmentCycles: {
          select: {
            ...getBaseRecruitmentCycleQueryArgs().select,
            divisionCounts: { select: { teamTypeId: true, retainedMembers: true } }
          }
        }
      }
    });

    if (!executiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }
    if (executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }
    if (executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    // totals a metric across terms, staying undefined if no term has it entered
    const sum = (values: (number | null)[]): number | undefined => {
      const entered = values.filter((value): value is number => value !== null);
      return entered.length === 0 ? undefined : entered.reduce((total, value) => total + value, 0);
    };

    const termOrder = [Term.FALL, Term.SPRING];
    const cycles = [...executiveSummary.recruitmentCycles].sort(
      (a, b) => termOrder.indexOf(a.term as Term) - termOrder.indexOf(b.term as Term)
    );
    const latest = (values: (number | null)[]): number | undefined =>
      values.filter((value): value is number => value !== null).at(-1);

    if (!teamTypeId) {
      return {
        executiveSummaryId,
        eventsHeld: sum(cycles.map((cycle) => cycle.eventsHeld)),
        signUps: sum(cycles.map((cycle) => cycle.signUps)),
        onboarded: sum(cycles.map((cycle) => cycle.onboarded)),
        activeMembers: latest(cycles.map((cycle) => cycle.activeMembers)),
        activeNewMembers: latest(cycles.map((cycle) => cycle.activeNewMembers)),
        retainedMembers: latest(cycles.map((cycle) => cycle.retainedMembers))
      };
    }

    const teamType = await prisma.team_Type.findUnique({ where: { teamTypeId } });
    if (!teamType) {
      throw new NotFoundException('Team Type', teamTypeId);
    }
    if (teamType.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Team Type');
    }

    const subteams = await prisma.team.findMany({
      where: { teamTypeId, organizationId: organization.organizationId, dateArchived: null },
      select: {
        teamId: true,
        teamName: true,
        headId: true,
        members: { select: { userId: true } },
        leads: { select: { userId: true } }
      },
      orderBy: { teamName: 'asc' }
    });

    const { seasonStartDate, seasonEndDate } = executiveSummary;
    // the season end is inclusive, so meetings are excluded from the start of the following day
    const exclusiveSeasonEnd = seasonEndDate
      ? new Date(Date.UTC(seasonEndDate.getUTCFullYear(), seasonEndDate.getUTCMonth(), seasonEndDate.getUTCDate() + 1))
      : undefined;
    const meetings = await prisma.meeting_Attendance.findMany({
      where: {
        organizationId: organization.organizationId,
        team: { teamTypeId },
        openedAt: {
          ...(seasonStartDate ? { gte: seasonStartDate } : {}),
          ...(exclusiveSeasonEnd ? { lt: exclusiveSeasonEnd } : {})
        }
      },
      select: { _count: { select: { attendees: true } } }
    });
    const totalAttendees = meetings.reduce((total, meeting) => total + meeting._count.attendees, 0);

    return {
      executiveSummaryId,
      teamTypeId,
      averageAttendees: meetings.length === 0 ? undefined : Math.round((totalAttendees / meetings.length) * 10) / 10,
      retainedMembers: latest(
        cycles.flatMap((cycle) =>
          cycle.divisionCounts.filter((count) => count.teamTypeId === teamTypeId).map((count) => count.retainedMembers)
        )
      ),
      subteams: subteams.map((team) => ({
        teamName: team.teamName,
        // the head and leads count as active members, and may not be in the members list
        activeMembers: new Set([team.headId, ...team.leads.map((u) => u.userId), ...team.members.map((u) => u.userId)]).size
      }))
    };
  }

  /**
   * Edits an existing competition performance entry.
   * Only the fields that are provided are changed; undefined leaves a field as it is and null clears it.
   * @param submitter the user editing the competition performance
   * @param organization the organization the competition performance belongs to
   * @param finalPlace the updated final place, null to clear it, or undefined to leave it unchanged
   * @param totalPointsEarned the updated total points earned, null to clear it, or undefined to leave it unchanged
   * @param maxPoints the updated max points, null to clear it, or undefined to leave it unchanged
   * @param bestStaticEvent the updated best static event, null to clear it, or undefined to leave it unchanged
   * @param worstStaticEvent the updated worst static event, null to clear it, or undefined to leave it unchanged
   * @param bestDynamicEvent the updated best dynamic event, null to clear it, or undefined to leave it unchanged
   * @param worstDynamicEvent the updated worst dynamic event, null to clear it, or undefined to leave it unchanged
   * @param accelerationTopTimeSeconds the updated acceleration top time, null to clear it, or undefined to leave it unchanged
   * @param autocrossTopTimeSeconds the updated autocross top time, null to clear it, or undefined to leave it unchanged
   * @param enduranceLapsCompleted the updated endurance laps completed, null to clear it, or undefined to leave it unchanged
   * @param maxLaps the updated max laps, null to clear it, or undefined to leave it unchanged
   * @param enduranceAvgLapTimeSeconds the updated endurance average lap time, null to clear it, or undefined to leave it unchanged
   * @param competitionPerformanceId the id of the competition performance being edited
   * @returns the updated competition performance
   * @throws AccessDeniedException if the submitter is not an admin and not on the ops team
   * @throws NotFoundException if the competition performance does not exist
   * @throws InvalidOrganizationException if the competition performance belongs to a different organization
   * @throws DeletedException if the competition performance has been deleted
   */
  static async editCompetitionPerformance(
    submitter: User,
    organization: Organization,
    finalPlace: number | null | undefined,
    totalPointsEarned: number | null | undefined,
    maxPoints: number | null | undefined,
    bestStaticEvent: string | null | undefined,
    worstStaticEvent: string | null | undefined,
    bestDynamicEvent: string | null | undefined,
    worstDynamicEvent: string | null | undefined,
    accelerationTopTimeSeconds: number | null | undefined,
    autocrossTopTimeSeconds: number | null | undefined,
    enduranceLapsCompleted: number | null | undefined,
    maxLaps: number | null | undefined,
    enduranceAvgLapTimeSeconds: number | null | undefined,
    competitionPerformanceId: string
  ) {
    const isAdminUser = await userHasPermission(submitter.userId, organization.organizationId, isAdmin);

    if (!isAdminUser && !(await isUserOnOpsTeam(submitter, organization.organizationId))) {
      throw new AccessDeniedException('edit a competition performance');
    }

    const currentCompetitionPerformance = await prisma.competition_Performance.findUnique({
      where: { competitionPerformanceId },
      include: { executiveSummary: { include: { car: { include: { wbsElement: true } } } } }
    });
    if (!currentCompetitionPerformance) {
      throw new NotFoundException('Competition Performance', competitionPerformanceId);
    }

    if (currentCompetitionPerformance.executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Competition Performance');
    }
    if (currentCompetitionPerformance.executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', currentCompetitionPerformance.executiveSummary.executiveSummaryId);
    }

    const updatedCompetitionPerformance = await prisma.competition_Performance.update({
      where: { competitionPerformanceId },
      data: {
        finalPlace,
        totalPointsEarned,
        maxPoints,
        bestStaticEvent,
        worstStaticEvent,
        bestDynamicEvent,
        worstDynamicEvent,
        accelerationTopTimeSeconds,
        autocrossTopTimeSeconds,
        enduranceLapsCompleted,
        maxLaps,
        enduranceAvgLapTimeSeconds
      },
      ...getBaseCompetitionPerformanceQueryArgs()
    });

    return competitionPerformanceTransformer(updatedCompetitionPerformance);
  }

  /**
   * Edits the recruitment cycle for a term of an executive summary and replaces its division counts.
   * Cars created through the app start with a cycle per term, but older executive summaries can be missing one,
   * so the cycle is created if it does not exist yet.
   * @param submitter the user editing the recruitment cycle
   * @param organization the organization the executive summary belongs to
   * @param eventsHeld the updated number of recruitment events held, null to clear it, or undefined to leave it unchanged
   * @param signUps the updated number of sign ups, null to clear it, or undefined to leave it unchanged
   * @param onboarded the updated number of members onboarded, null to clear it, or undefined to leave it unchanged
   * @param activeMembers the updated number of active members, null to clear it, or undefined to leave it unchanged
   * @param divisionCounts the new/returning member counts per division; replaces the cycle's existing division counts
   * @param executiveSummaryId the id of the executive summary the recruitment cycle belongs to
   * @param term the term of the recruitment cycle being edited
   * @returns the updated recruitment cycle
   * @throws AccessDeniedException if the submitter is not an admin and not on the ops team
   * @throws NotFoundException if the executive summary or any of the divisions do not exist
   * @throws InvalidOrganizationException if the executive summary or any of the divisions belong to a different organization
   * @throws DeletedException if the executive summary has been deleted
   * @throws HttpException if the same division is listed more than once
   */
  static async editRecruitmentCycle(
    submitter: User,
    organization: Organization,
    eventsHeld: number | null | undefined,
    signUps: number | null | undefined,
    onboarded: number | null | undefined,
    activeMembers: number | null | undefined,
    activeNewMembers: number | null | undefined,
    retainedMembers: number | null | undefined,
    divisionCounts: RecruitmentDivisionCountArgs[],
    executiveSummaryId: string,
    term: Term
  ) {
    const isAdminUser = await userHasPermission(submitter.userId, organization.organizationId, isAdmin);

    if (!isAdminUser) {
      let isOpsTeamMember = false;
      try {
        isOpsTeamMember = await isUserOnOpsTeam(submitter, organization.organizationId);
      } catch {
        // Ops team may not exist yet
      }
      if (!isOpsTeamMember) throw new AccessDeniedException('edit a recruitment cycle');
    }

    const executiveSummary = await prisma.executive_Summary.findUnique({
      where: { executiveSummaryId },
      select: { dateDeleted: true, car: { select: { wbsElement: { select: { organizationId: true } } } } }
    });
    if (!executiveSummary) {
      throw new NotFoundException('Executive Summary', executiveSummaryId);
    }
    if (executiveSummary.car.wbsElement.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Executive Summary');
    }
    if (executiveSummary.dateDeleted) {
      throw new DeletedException('Executive Summary', executiveSummaryId);
    }

    const teamTypeIds = divisionCounts.map((divisionCount) => divisionCount.teamTypeId);
    if (new Set(teamTypeIds).size !== teamTypeIds.length) {
      throw new HttpException(400, 'Each division can only be listed once per recruitment cycle');
    }

    const teamTypes = await prisma.team_Type.findMany({ where: { teamTypeId: { in: teamTypeIds } } });
    for (const teamTypeId of teamTypeIds) {
      const teamType = teamTypes.find((type) => type.teamTypeId === teamTypeId);
      if (!teamType) throw new NotFoundException('Team Type', teamTypeId);
      if (teamType.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team Type');
    }

    const saveRecruitmentCycle = () =>
      prisma.$transaction(async (tx) => {
        // the cycle is created if this executive summary has none for the term yet
        const { recruitmentCycleId } = await tx.recruitment_Cycle.upsert({
          where: { uniqueRecruitmentCycleTerm: { executiveSummaryId, term } },
          update: { eventsHeld, signUps, onboarded, activeMembers, activeNewMembers, retainedMembers },
          create: {
            executiveSummaryId,
            term,
            eventsHeld,
            signUps,
            onboarded,
            activeMembers,
            activeNewMembers,
            retainedMembers
          },
          select: { recruitmentCycleId: true }
        });

        // division counts that are no longer listed are removed so the cycle matches exactly what was submitted
        await tx.recruitment_Division_Count.deleteMany({
          where: { recruitmentCycleId, teamTypeId: { notIn: teamTypeIds } }
        });

        for (const { teamTypeId, newMembers, returningMembers, retainedMembers: divisionRetained } of divisionCounts) {
          await tx.recruitment_Division_Count.upsert({
            where: { uniqueDivisionCountPerCycle: { recruitmentCycleId, teamTypeId } },
            update: { newMembers, returningMembers, retainedMembers: divisionRetained },
            create: { recruitmentCycleId, teamTypeId, newMembers, returningMembers, retainedMembers: divisionRetained }
          });
        }

        return tx.recruitment_Cycle.findUniqueOrThrow({
          where: { recruitmentCycleId },
          select: {
            ...getBaseRecruitmentCycleQueryArgs().select,
            divisionCounts: getBaseRecruitmentDivisionCountQueryArgs()
          }
        });
      });

    let updatedRecruitmentCycle;
    try {
      updatedRecruitmentCycle = await saveRecruitmentCycle();
    } catch (error: unknown) {
      // two simultaneous first edits can both miss the cycle and race to create it; the loser retries as an update
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        updatedRecruitmentCycle = await saveRecruitmentCycle();
      } else {
        throw error;
      }
    }

    return recruitmentCycleTransformer(updatedRecruitmentCycle);
  }
}
