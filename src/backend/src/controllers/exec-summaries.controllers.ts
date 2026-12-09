/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { NextFunction, Request, Response } from 'express';
import { EditNewMemberSignUpsArgs, EditRecruitmentCycleArgs } from 'shared';
import ExecSummaryServices from '../services/exec-summaries.services.js';

export default class ExecSummaryController {
  static async editExecutiveSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const { executiveSummaryId } = req.params as Record<string, string>;
      const { goals, winsAndImprovements, budgetNotes, recruitmentNotes, seasonStartDate, seasonEndDate } = req.body;

      const executiveSummary = await ExecSummaryServices.editExecutiveSummary(
        req.currentUser,
        req.organization,
        goals,
        winsAndImprovements,
        budgetNotes,
        recruitmentNotes,
        seasonStartDate === undefined || seasonStartDate === null ? seasonStartDate : new Date(seasonStartDate),
        seasonEndDate === undefined || seasonEndDate === null ? seasonEndDate : new Date(seasonEndDate),
        executiveSummaryId
      );
      res.status(200).json(executiveSummary);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editCompetitionDocumentsSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const { executiveSummaryId } = req.params as Record<string, string>;
      const { submittedOnTimeCount, firstSubmissionRejectedCount, source, dateSynced } = req.body;

      const competitionDocumentsSummary = await ExecSummaryServices.editCompetitionDocumentsSummary(
        req.currentUser,
        req.organization,
        executiveSummaryId,
        {
          submittedOnTimeCount,
          firstSubmissionRejectedCount,
          source,
          dateSynced: dateSynced === undefined || dateSynced === null ? dateSynced : new Date(dateSynced)
        }
      );
      res.status(200).json(competitionDocumentsSummary);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getSingleExecutiveSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const { execSummaryId } = req.params as Record<string, string>;

      const summary = await ExecSummaryServices.getSingleExecutiveSummary(req.organization, execSummaryId, req.currentUser);
      res.status(200).json(summary);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllExecutiveSummaries(req: Request, res: Response, next: NextFunction) {
    try {
      const summaries = await ExecSummaryServices.getAllExecutiveSummaries(req.organization, req.currentUser);
      res.status(200).json(summaries);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getNewMemberSignUpEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const events = await ExecSummaryServices.getNewMemberSignUpEvents(req.organization, req.currentUser);
      res.status(200).json(events);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getNewMemberCalendarEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const events = await ExecSummaryServices.getNewMemberCalendarEvents(req.organization, req.currentUser);
      res.status(200).json(events);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editNewMemberSignUps(req: Request, res: Response, next: NextFunction) {
    try {
      const { eventId } = req.params as Record<string, string>;
      const { signUps }: EditNewMemberSignUpsArgs = req.body;

      const event = await ExecSummaryServices.editNewMemberSignUps(req.currentUser, req.organization, eventId, signUps);
      res.status(200).json(event);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getVehicleDevelopmentSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const { execSummaryId } = req.params as Record<string, string>;
      const { teamId } = req.query as Record<string, string | undefined>;

      const summary = await ExecSummaryServices.getVehicleDevelopmentSummary(
        req.organization,
        execSummaryId,
        req.currentUser,
        teamId
      );
      res.status(200).json(summary);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getBudgetSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const { execSummaryId } = req.params as Record<string, string>;

      const { teamTypeId } = req.query as Record<string, string | undefined>;

      const summary = await ExecSummaryServices.getBudgetSummary(
        req.organization,
        execSummaryId,
        req.currentUser,
        teamTypeId
      );
      res.status(200).json(summary);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getTeamAttendanceByWeek(req: Request, res: Response, next: NextFunction) {
    try {
      const { execSummaryId } = req.params as Record<string, string>;
      const { teamTypeId } = req.query as Record<string, string>;

      const attendance = await ExecSummaryServices.getTeamAttendanceByWeek(
        req.organization,
        execSummaryId,
        teamTypeId,
        req.currentUser
      );
      res.status(200).json(attendance);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getMembershipSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const { execSummaryId } = req.params as Record<string, string>;

      const { teamTypeId } = req.query as Record<string, string | undefined>;

      const summary = await ExecSummaryServices.getMembershipSummary(
        req.organization,
        execSummaryId,
        req.currentUser,
        teamTypeId
      );
      res.status(200).json(summary);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editCompetitionPerformance(req: Request, res: Response, next: NextFunction) {
    try {
      const { competitionPerformanceId } = req.params as Record<string, string>;
      const {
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
      } = req.body;

      const competitionPerformance = await ExecSummaryServices.editCompetitionPerformance(
        req.currentUser,
        req.organization,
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
        enduranceAvgLapTimeSeconds,
        competitionPerformanceId
      );
      res.status(200).json(competitionPerformance);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editRecruitmentCycle(req: Request, res: Response, next: NextFunction) {
    try {
      const { execSummaryId } = req.params as Record<string, string>;
      const {
        term,
        eventsHeld,
        signUps,
        onboarded,
        activeMembers,
        activeNewMembers,
        retainedMembers,
        divisionCounts
      }: EditRecruitmentCycleArgs = req.body;

      const recruitmentCycle = await ExecSummaryServices.editRecruitmentCycle(
        req.currentUser,
        req.organization,
        eventsHeld,
        signUps,
        onboarded,
        activeMembers,
        activeNewMembers,
        retainedMembers,
        divisionCounts,
        execSummaryId,
        term
      );
      res.status(200).json(recruitmentCycle);
    } catch (error: unknown) {
      next(error);
    }
  }
}
