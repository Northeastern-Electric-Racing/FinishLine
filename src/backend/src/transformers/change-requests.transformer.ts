import { CR_Type, Prisma } from '@prisma/client';
import {
  ChangeRequest,
  StandardChangeRequest,
  ActivationChangeRequest,
  StageGateChangeRequest,
  ProjectProposedChanges,
  WbsElementStatus,
  WorkPackageProposedChanges,
  WorkPackageStage,
  BudgetChangeRequest,
  isWorkPackageWbs,
  ChangeRequestStatus
} from 'shared';
import { wbsNumOf } from '../utils/utils.js';
import { calculateChangeRequestStatus } from '../utils/change-requests.utils.js';
import { getDateImplemented } from '../utils/change-requests.utils.js';
import { userTransformer } from './user.transformer.js';
import { descBulletConverter } from '../utils/description-bullets.utils.js';
import { baseTeamTransformer } from './teams.transformer.js';
import { HttpException } from '../utils/errors.utils.js';
import {
  ChangeRequestGuestQueryArgs,
  ChangeRequestManyQueryArgs,
  ChangeRequestWithProjectAndWorkPackageQueryArgs,
  WbsProposedChangeQueryArgs,
  WorkPackageProposedChangesQueryArgs
} from '../prisma-query-args/change-requests.query-args.js';
import { accountCodeTransformer, otherProductReasonTransformer } from './reimbursement-requests.transformer.js';
import { GuestChangeRequest } from '../../../shared/src/types/change-request-types.js';
import { computeTriageScore, TriageScoreInput } from '../utils/triage-score.utils.js';

const projectProposedChangesTransformer = (
  wbsProposedChanges: Prisma.Wbs_Proposed_ChangesGetPayload<WbsProposedChangeQueryArgs>
): ProjectProposedChanges => {
  const { projectProposedChanges } = wbsProposedChanges;
  if (!projectProposedChanges) throw new HttpException(404, 'Project Proposed Changes not found');

  return {
    id: wbsProposedChanges.wbsProposedChangesId,
    name: wbsProposedChanges.name,
    status: wbsProposedChanges.status as WbsElementStatus,
    links: wbsProposedChanges.links,
    lead: wbsProposedChanges.lead ? userTransformer(wbsProposedChanges.lead) : undefined,
    manager: wbsProposedChanges.manager ? userTransformer(wbsProposedChanges.manager) : undefined,
    summary: projectProposedChanges.summary,
    budget: projectProposedChanges.budget,
    descriptionBullets: wbsProposedChanges.proposedDescriptionBulletChanges.map(descBulletConverter),
    teams: projectProposedChanges.teams.map(baseTeamTransformer),
    carNumber: projectProposedChanges.car?.wbsElement.carNumber ?? undefined,
    workPackageProposedChanges: projectProposedChanges.workPackageProposedChanges.map(workPackageProposedChangesTransformer)
  };
};

const workPackageProposedChangesTransformer = (
  workPackageProposedChanges: Prisma.Work_Package_Proposed_ChangesGetPayload<WorkPackageProposedChangesQueryArgs>
): WorkPackageProposedChanges => {
  const { wbsProposedChanges } = workPackageProposedChanges;

  return {
    id: workPackageProposedChanges.workPackageProposedChangesId,
    name: wbsProposedChanges.name,
    status: wbsProposedChanges.status as WbsElementStatus,
    links: wbsProposedChanges.links,
    lead: wbsProposedChanges.lead ? userTransformer(wbsProposedChanges.lead) : undefined,
    manager: wbsProposedChanges.manager ? userTransformer(wbsProposedChanges.manager) : undefined,
    startDate: workPackageProposedChanges.startDate,
    duration: workPackageProposedChanges.duration,
    blockedBy: workPackageProposedChanges.blockedBy.map(wbsNumOf),
    descriptionBullets: wbsProposedChanges.proposedDescriptionBulletChanges.map(descBulletConverter),
    stage: (workPackageProposedChanges.stage as WorkPackageStage) || undefined,
    timelineChangeFromUnmarkedBlocker: workPackageProposedChanges.timelineChangeFromUnmarkedBlocker
  };
};

const triageScoreInputOf = (changeRequest: {
  type: CR_Type;
  snapshotBlockingCount: number | null;
  snapshotStartDate: Date | null;
  snapshotBudget: number | null;
  budgetChangeRequest: { proposedBudget: number } | null;
  activationChangeRequest: { startDate: Date } | null;
  wbsProposedChanges: {
    projectProposedChanges: { budget: number } | null;
    workPackageProposedChanges: { startDate: Date } | null;
  } | null;
}): TriageScoreInput => {
  // budget CRs store cents; project budgets are whole dollars
  const budgetChange =
    changeRequest.snapshotBudget === null
      ? undefined
      : changeRequest.budgetChangeRequest
        ? { proposed: changeRequest.budgetChangeRequest.proposedBudget, current: changeRequest.snapshotBudget }
        : changeRequest.wbsProposedChanges?.projectProposedChanges
          ? {
              proposed: changeRequest.wbsProposedChanges.projectProposedChanges.budget * 100,
              current: changeRequest.snapshotBudget * 100
            }
          : undefined;

  // activation CRs propose a new start date directly; standard CRs propose one through their work package changes
  const proposedStartDate =
    changeRequest.activationChangeRequest?.startDate ??
    changeRequest.wbsProposedChanges?.workPackageProposedChanges?.startDate;

  const msPerDay = 1000 * 60 * 60 * 24;
  const timelineChangeInDays =
    proposedStartDate && changeRequest.snapshotStartDate
      ? Math.round((proposedStartDate.getTime() - changeRequest.snapshotStartDate.getTime()) / msPerDay)
      : 0;

  return {
    type: changeRequest.type,
    blockingCount: changeRequest.snapshotBlockingCount ?? 0,
    timelineChangeInDays,
    ...(budgetChange ? { budgetChange } : {})
  };
};

export const changeRequestManyTransformer = (
  changeRequest: Prisma.Change_RequestGetPayload<ChangeRequestManyQueryArgs>
): ChangeRequest | StandardChangeRequest | ActivationChangeRequest | StageGateChangeRequest | BudgetChangeRequest => {
  const status = calculateChangeRequestStatus(changeRequest);

  return {
    crId: changeRequest.crId,
    identifier: changeRequest.identifier,
    wbsNum: changeRequest.wbsElement ? wbsNumOf(changeRequest.wbsElement) : undefined,
    wbsName: changeRequest.wbsElement?.name ?? undefined,
    category: changeRequest.category ? otherProductReasonTransformer(changeRequest.category) : undefined,
    accountCode: changeRequest.accountCode ? accountCodeTransformer(changeRequest.accountCode) : undefined,
    submitter: userTransformer(changeRequest.submitter),
    dateSubmitted: changeRequest.dateSubmitted,
    type: changeRequest.type,
    reviewer: changeRequest.reviewer ? userTransformer(changeRequest.reviewer) : undefined,
    dateReviewed: changeRequest.dateReviewed ?? undefined,
    accepted: changeRequest.accepted ?? undefined,
    reviewNotes: changeRequest.reviewNotes ?? undefined,
    dateImplemented: getDateImplemented(changeRequest),
    implementedChanges: [],
    status,
    // standard cr fields — not included in many query
    why: undefined,
    projectProposedChanges: undefined,
    workPackageProposedChanges: undefined,
    originalProjectData: undefined,
    originalWorkPackageData: undefined,
    // activation cr fields
    lead: changeRequest.activationChangeRequest?.lead
      ? userTransformer(changeRequest.activationChangeRequest.lead)
      : undefined,
    manager: changeRequest.activationChangeRequest?.manager
      ? userTransformer(changeRequest.activationChangeRequest.manager)
      : undefined,
    startDate: changeRequest.activationChangeRequest?.startDate ?? undefined,
    confirmDetails: changeRequest.activationChangeRequest?.confirmDetails ?? undefined,
    // stage gate cr fields
    leftoverBudget: changeRequest.stageGateChangeRequest?.leftoverBudget ?? undefined,
    confirmDone: changeRequest.stageGateChangeRequest?.confirmDone ?? undefined,
    requestedReviewers: changeRequest.requestedReviewers.map(userTransformer) ?? [],
    // budget cr fields
    proposedBudget: changeRequest.budgetChangeRequest?.proposedBudget ?? undefined,
    triageScore: computeTriageScore(triageScoreInputOf(changeRequest))
  };
};

const changeRequestTransformer = (
  changeRequest: Prisma.Change_RequestGetPayload<ChangeRequestWithProjectAndWorkPackageQueryArgs>
): ChangeRequest | StandardChangeRequest | ActivationChangeRequest | StageGateChangeRequest | BudgetChangeRequest => {
  const status = calculateChangeRequestStatus(changeRequest);

  const wbsName = changeRequest.wbsElement
    ? !isWorkPackageWbs(changeRequest.wbsElement)
      ? changeRequest.wbsElement?.name
      : `${changeRequest.wbsElement?.workPackage?.project.wbsElement.name} - ${changeRequest.wbsElement?.name}`
    : undefined;

  return {
    crId: changeRequest.crId,
    identifier: changeRequest.identifier,
    wbsNum: changeRequest.wbsElement ? wbsNumOf(changeRequest.wbsElement) : undefined,
    wbsName,
    category: changeRequest.category ? otherProductReasonTransformer(changeRequest.category) : undefined,
    accountCode: changeRequest.accountCode ? accountCodeTransformer(changeRequest.accountCode) : undefined,
    submitter: userTransformer(changeRequest.submitter),
    dateSubmitted: changeRequest.dateSubmitted,
    type: changeRequest.type,
    reviewer: changeRequest.reviewer ? userTransformer(changeRequest.reviewer) : undefined,
    dateReviewed: changeRequest.dateReviewed ?? undefined,
    accepted: changeRequest.accepted ?? undefined,
    reviewNotes: changeRequest.reviewNotes ?? undefined,
    previousReviews: changeRequest.previousReviews.map((review) => ({
      reviewer: review.reviewer,
      accepted: review.accepted,
      reviewNotes: review.reviewNotes ?? undefined,
      dateReviewed: review.dateReviewed,
      projectProposedChanges: review.wbsProposedChanges?.projectProposedChanges
        ? projectProposedChangesTransformer(review.wbsProposedChanges)
        : undefined,
      workPackageProposedChanges: review.wbsProposedChanges?.workPackageProposedChanges
        ? workPackageProposedChangesTransformer(review.wbsProposedChanges.workPackageProposedChanges)
        : undefined
    })),
    dateImplemented: getDateImplemented(changeRequest),
    implementedChanges: changeRequest.changes.map((change) => ({
      wbsNum: change.wbsElement ? wbsNumOf(change.wbsElement) : undefined,
      category: change.category ? otherProductReasonTransformer(change.category) : undefined,
      accountCode: change.accountCode ? accountCodeTransformer(change.accountCode) : undefined,
      changeId: change.changeId,
      changeRequestIdentifier: changeRequest.identifier,
      changeRequestId: change.changeRequestId,
      implementer: userTransformer(change.implementer),
      detail: change.detail,
      dateImplemented: change.dateImplemented
    })),
    status,
    // standard cr fields
    why: changeRequest.why ?? undefined,
    projectProposedChanges: changeRequest.wbsProposedChanges?.projectProposedChanges
      ? projectProposedChangesTransformer(changeRequest.wbsProposedChanges)
      : undefined,
    workPackageProposedChanges: changeRequest.wbsProposedChanges?.workPackageProposedChanges
      ? workPackageProposedChangesTransformer(changeRequest.wbsProposedChanges.workPackageProposedChanges)
      : undefined,
    originalProjectData: undefined,
    originalWorkPackageData: undefined,
    // activation cr fields
    lead: changeRequest.activationChangeRequest?.lead
      ? userTransformer(changeRequest.activationChangeRequest.lead)
      : undefined,
    manager: changeRequest.activationChangeRequest?.manager
      ? userTransformer(changeRequest.activationChangeRequest.manager)
      : undefined,
    startDate: changeRequest.activationChangeRequest?.startDate ?? undefined,
    confirmDetails: changeRequest.activationChangeRequest?.confirmDetails ?? undefined,
    // stage gate cr fields
    leftoverBudget: changeRequest.stageGateChangeRequest?.leftoverBudget ?? undefined,
    confirmDone: changeRequest.stageGateChangeRequest?.confirmDone ?? undefined,
    requestedReviewers: changeRequest.requestedReviewers.map(userTransformer) ?? [],
    // budget cr fields
    proposedBudget: changeRequest.budgetChangeRequest?.proposedBudget ?? undefined,
    triageScore: computeTriageScore(triageScoreInputOf(changeRequest))
  };
};

export default changeRequestTransformer;

export const guestChangeRequestTransformer = (
  changeRequest: Prisma.Change_RequestGetPayload<ChangeRequestGuestQueryArgs>
): GuestChangeRequest => {
  const status = changeRequest.changes.length
    ? ChangeRequestStatus.Implemented
    : changeRequest.accepted && changeRequest.dateReviewed
      ? ChangeRequestStatus.Accepted
      : changeRequest.dateReviewed
        ? ChangeRequestStatus.Denied
        : ChangeRequestStatus.Open;

  const wbsName = changeRequest.wbsElement
    ? !isWorkPackageWbs(changeRequest.wbsElement)
      ? changeRequest.wbsElement?.name
      : `${changeRequest.wbsElement?.workPackage?.project.wbsElement.name} - ${changeRequest.wbsElement?.name}`
    : undefined;

  return {
    crId: changeRequest.crId,
    submitter: userTransformer(changeRequest.submitter),
    identifier: changeRequest.identifier,
    type: changeRequest.type,
    status,
    teamTypeNames: changeRequest.wbsElement
      ? isWorkPackageWbs(changeRequest.wbsElement)
        ? (changeRequest.wbsElement.workPackage?.project?.teams
            .map((team) => team.teamType?.name)
            .filter((name) => name !== undefined) ?? [])
        : (changeRequest.wbsElement.project?.teams.map((team) => team.teamType?.name).filter((name) => name !== undefined) ??
          [])
      : [],
    accepted: changeRequest.accepted ?? undefined,
    reviewer: changeRequest.reviewer ? userTransformer(changeRequest.reviewer) : undefined,
    wbsNum: changeRequest.wbsElement ? wbsNumOf(changeRequest.wbsElement) : undefined,
    wbsName
  };
};
