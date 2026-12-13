/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import express from 'express';
import { DataSource, Term } from 'shared';
import { body, query } from 'express-validator';
import { intMinZero, isOptionalDate, nonEmptyString, validateInputs } from '../utils/validation.utils.js';
import ExecSummaryController from '../controllers/exec-summaries.controllers.js';

const execSummaryRouter = express.Router();

execSummaryRouter.get('/', ExecSummaryController.getAllExecutiveSummaries);
execSummaryRouter.get('/new-member-sign-ups', ExecSummaryController.getNewMemberSignUpEvents);
execSummaryRouter.get('/new-member-events', ExecSummaryController.getNewMemberCalendarEvents);
execSummaryRouter.get('/:execSummaryId', ExecSummaryController.getSingleExecutiveSummary);
execSummaryRouter.get(
  '/:execSummaryId/vehicle-development',
  query('teamId').optional().isString(),
  validateInputs,
  ExecSummaryController.getVehicleDevelopmentSummary
);
execSummaryRouter.get(
  '/:execSummaryId/team-attendance',
  nonEmptyString(query('teamTypeId')),
  validateInputs,
  ExecSummaryController.getTeamAttendanceByWeek
);
execSummaryRouter.get(
  '/:execSummaryId/budget',
  query('teamTypeId').optional().isString(),
  validateInputs,
  ExecSummaryController.getBudgetSummary
);
execSummaryRouter.get(
  '/:execSummaryId/membership-summary',
  query('teamTypeId').optional().isString(),
  validateInputs,
  ExecSummaryController.getMembershipSummary
);

execSummaryRouter.post(
  '/:executiveSummaryId/edit',
  body('goals').isString(),
  body('winsAndImprovements').isString(),
  body('budgetNotes').isString(),
  body('recruitmentNotes').isString(),
  isOptionalDate(body('seasonStartDate')).optional({ nullable: true }),
  isOptionalDate(body('seasonEndDate')).optional({ nullable: true }),
  validateInputs,
  ExecSummaryController.editExecutiveSummary
);

execSummaryRouter.post(
  '/competition-performance/:competitionPerformanceId/edit',
  body('finalPlace').optional({ nullable: true }).isInt(),
  body('totalPointsEarned').optional({ nullable: true }).isInt(),
  body('maxPoints').optional({ nullable: true }).isInt(),
  body('bestStaticEvent').optional({ nullable: true }).isString(),
  body('worstStaticEvent').optional({ nullable: true }).isString(),
  body('bestDynamicEvent').optional({ nullable: true }).isString(),
  body('worstDynamicEvent').optional({ nullable: true }).isString(),
  body('accelerationTopTimeSeconds').optional({ nullable: true }).isFloat({ min: 0 }),
  body('autocrossTopTimeSeconds').optional({ nullable: true }).isFloat({ min: 0 }),
  body('enduranceLapsCompleted').optional({ nullable: true }).isInt(),
  body('maxLaps').optional({ nullable: true }).isInt(),
  body('enduranceAvgLapTimeSeconds').optional({ nullable: true }).isFloat({ min: 0 }),
  validateInputs,
  ExecSummaryController.editCompetitionPerformance
);

execSummaryRouter.post(
  '/:executiveSummaryId/competition-documents-summary/edit',
  intMinZero(body('submittedOnTimeCount')).optional({ nullable: true }),
  intMinZero(body('firstSubmissionRejectedCount')).optional({ nullable: true }),
  body('source').optional().isIn(Object.values(DataSource)),
  isOptionalDate(body('dateSynced')).optional({ nullable: true }),
  validateInputs,
  ExecSummaryController.editCompetitionDocumentsSummary
);

execSummaryRouter.post(
  '/:execSummaryId/recruitment-cycle/edit',
  body('term').isIn(Object.values(Term)),
  intMinZero(body('eventsHeld')).optional({ nullable: true }),
  intMinZero(body('signUps')).optional({ nullable: true }),
  intMinZero(body('onboarded')).optional({ nullable: true }),
  intMinZero(body('activeMembers')).optional({ nullable: true }),
  intMinZero(body('activeNewMembers')).optional({ nullable: true }),
  intMinZero(body('retainedMembers')).optional({ nullable: true }),
  body('divisionCounts').isArray(),
  nonEmptyString(body('divisionCounts.*.teamTypeId')),
  intMinZero(body('divisionCounts.*.newMembers')).optional({ nullable: true }),
  intMinZero(body('divisionCounts.*.returningMembers')).optional({ nullable: true }),
  intMinZero(body('divisionCounts.*.retainedMembers')).optional({ nullable: true }),
  validateInputs,
  ExecSummaryController.editRecruitmentCycle
);

execSummaryRouter.post(
  '/new-member-events/:eventId/sign-ups/edit',
  intMinZero(body('signUps')).optional({ nullable: true }),
  validateInputs,
  ExecSummaryController.editNewMemberSignUps
);

export default execSummaryRouter;
