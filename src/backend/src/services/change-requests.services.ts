import {
  ActivationChangeRequest,
  BudgetChangeRequest,
  ChangeRequest,
  formatDateOnly,
  isAdmin,
  isGuest,
  isLeadership,
  isProjectWbs,
  ProjectProposedChangesCreateArgs,
  StageGateChangeRequest,
  StandardChangeRequest,
  WbsNumber,
  wbsPipe,
  WorkPackageProposedChangesCreateArgs,
  User,
  isHead,
  isWithinBuffer,
  isSameDayUTC,
  GuestChangeRequest
} from 'shared';
import prisma, { PrismaTransactionClient } from '../prisma/prisma.js';
import {
  AccessDeniedAdminOnlyException,
  AccessDeniedException,
  AccessDeniedGuestException,
  AccessDeniedMemberException,
  HttpException,
  NotFoundException,
  DeletedException,
  InvalidOrganizationException
} from '../utils/errors.utils.js';
import changeRequestTransformer, {
  changeRequestManyTransformer,
  guestChangeRequestTransformer
} from '../transformers/change-requests.transformer.js';
import {
  allChangeRequestsReviewed,
  buildCRDiff,
  validateProposedChangesFields,
  applyProjectProposedChanges,
  applyWorkPackageProposedChanges,
  validateNoUnreviewedOpenCRs,
  sendCRSubmitterReviewedNotification,
  validateWbsElement,
  validateNoUnreviewedOpenOtherReasonCRs,
  validateNoUnreviewedOpenAccountCodeCRs,
  createCurrentChangeRequestReview
} from '../utils/change-requests.utils.js';
import { CR_Type, WBS_Element_Status, Prisma, Organization } from '@prisma/client';
import { getUserFullName, getUsersWithSettings, userHasPermission } from '../utils/users.utils.js';
import { throwIfUncheckedDescriptionBullets } from '../utils/description-bullets.utils.js';
import { buildChangeDetail } from '../utils/changes.utils.js';
import {
  addSlackThreadsToChangeRequest,
  sendActivationStartDateChangedNotification,
  sendAndGetSlackCRNotifications,
  sendSlackCRResubmittedToThread,
  sendSlackCRStatusToThread,
  sendSlackRequestedReviewNotification,
  sendStandardCRCreatedNotification,
  sendCascadeTimelineChangeNotification,
  WorkPackageTimelineChange
} from '../utils/slack.utils.js';
import {
  ChangeRequestWithProjectAndWorkPackageQueryArgs,
  getChangeRequestQueryArgs,
  getChangeRequestWithProjectAndWorkPackageQueryArgs,
  getGuestChangeRequestQueryArgs,
  getManyChangeRequestQueryArgs
} from '../prisma-query-args/change-requests.query-args.js';
import { sendCrRequestReviewPopUp, sendCrReviewedPopUp } from '../utils/pop-up.utils.js';
import { wbsNumOf } from '../utils/utils.js';
export default class ChangeRequestsService {
  /**
   * Describes a change to the work package a change request is on, for the cascade notification
   * @param foundCR the change request, on a work package
   * @returns the work package's old and new timeline
   */
  private static timelineChangeOf(
    foundCR: Prisma.Change_RequestGetPayload<ChangeRequestWithProjectAndWorkPackageQueryArgs>,
    oldStartDate: Date,
    oldDuration: number,
    newStartDate: Date,
    newDuration: number
  ): WorkPackageTimelineChange | undefined {
    if (!foundCR.wbsElement) return undefined;
    return {
      wbsElementId: foundCR.wbsElement.wbsElementId,
      organizationId: foundCR.organizationId,
      name: foundCR.wbsElement.name,
      wbsNum: wbsNumOf(foundCR.wbsElement),
      oldStartDate,
      oldDuration,
      newStartDate,
      newDuration
    };
  }
  /**
   * Gets the change request for the given Id
   * @param crId The change request id
   * @param organization The organization the user is currently in
   * @returns The change request with the given id
   * @throws if the change request does not exist
   */
  static async getChangeRequestByID(crId: string, organization: Organization): Promise<ChangeRequest> {
    const changeRequest = await prisma.change_Request.findUnique({
      where: { crId },
      ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
    });

    if (!changeRequest) throw new NotFoundException('Change Request', crId);
    if (changeRequest.dateDeleted) throw new DeletedException('Change Request', crId);
    if (changeRequest.organizationId !== organization.organizationId)
      throw new InvalidOrganizationException('Change Request');

    return changeRequestTransformer(changeRequest);
  }

  /**
   * Gets all the change requests in the database for the given organization
   * @param organization The organization the user is currently in
   * @returns All of the change requests
   */
  static async getAllChangeRequests(organization: Organization, carId?: string): Promise<ChangeRequest[]> {
    const changeRequests = await prisma.change_Request.findMany({
      where: {
        dateDeleted: null,
        organizationId: organization.organizationId,
        ...(carId && { wbsElement: { OR: [{ project: { carId } }, { workPackage: { project: { carId } } }] } })
      },
      ...getManyChangeRequestQueryArgs(organization.organizationId)
    });

    return changeRequests.map(changeRequestManyTransformer);
  }

  /**
   * Gets all the change requests in the database for the given organization, tailored to the guest cr page
   * @param organization The organization the user is currently in
   * @returns All of the change requests
   */
  static async getAllGuestChangeRequests(organization: Organization): Promise<GuestChangeRequest[]> {
    const changeRequests = await prisma.change_Request.findMany({
      where: { dateDeleted: null, organizationId: organization.organizationId },
      ...getGuestChangeRequestQueryArgs(organization.organizationId)
    });

    return changeRequests.map(guestChangeRequestTransformer);
  }

  /**
   * Gets a user's change requests that they have been requested reviewer for or, if they are leadership, their teams change requests as well
   * @param user The user to get their to review change requests for
   * @param organization The organization the user is in
   * @returns The user's change requests for them to review
   */
  static async getToReviewChangeRequests(user: User, organization: Organization, carId?: string): Promise<ChangeRequest[]> {
    const wbsOr: Prisma.WBS_ElementWhereInput[] = [{ managerId: user.userId }, { leadId: user.userId }];

    if (await userHasPermission(user.userId, organization.organizationId, isLeadership)) {
      wbsOr.push({
        project: {
          teams: {
            some: {
              OR: [
                { headId: user.userId },
                { leads: { some: { userId: user.userId } } },
                { members: { some: { userId: user.userId } } }
              ]
            }
          }
        }
      });
    }

    const queryOr: Prisma.Change_RequestWhereInput[] = [
      { requestedReviewers: { some: { userId: user.userId } } },
      { wbsElement: { OR: wbsOr } }
    ];

    const changeRequests = await prisma.change_Request.findMany({
      where: {
        dateDeleted: null,
        AND: [
          // no current review means it's waiting for review
          { currentReviewId: null },
          {
            NOT: [{ type: { in: [CR_Type.ACTIVATION, CR_Type.STAGE_GATE] } }, { submitterId: user.userId }]
          },
          ...(carId ? [{ wbsElement: { OR: [{ project: { carId } }, { workPackage: { project: { carId } } }] } }] : [])
        ],
        organizationId: organization.organizationId,
        OR: queryOr
      },
      ...getManyChangeRequestQueryArgs(organization.organizationId)
    });

    return changeRequests.map(changeRequestManyTransformer);
  }

  /**
   * Gets all the unreviewed change requests for the current user
   * @param user The user to get the change requests for
   * @param wbsnum Optional wbs number to filter the request for
   * @param organization The organization the user is currently in
   * @returns The users unreviewed change requests
   */
  static async getUnreviewedChangeRequests(
    user: User,
    wbsnum: WbsNumber | undefined,
    organization: Organization,
    carId?: string
  ): Promise<ChangeRequest[]> {
    const queryAnd: Prisma.Change_RequestWhereInput[] = [{ currentReviewId: null }, { changes: { none: {} } }];

    if (wbsnum) queryAnd.push({ wbsElementId: (await validateWbsElement(wbsnum, organization)).wbsElementId });
    else {
      queryAnd.push({ submitterId: user.userId });
      queryAnd.push(
        ...(carId ? [{ wbsElement: { OR: [{ project: { carId } }, { workPackage: { project: { carId } } }] } }] : [])
      );
    }

    const changeRequests = await prisma.change_Request.findMany({
      where: {
        organizationId: organization.organizationId,
        AND: queryAnd,
        dateDeleted: null
      },
      ...getManyChangeRequestQueryArgs(organization.organizationId)
    });

    return changeRequests.map(changeRequestManyTransformer);
  }

  /**
   * Gets the users approved change requests from the last five days
   * @param user The user to get their approved change requests for
   * @param wbsnum Optional wbs number to filter the request for
   * @param organization The organization the user is currently in
   * @returns The users approved change requests
   */
  static async getApprovedChangeRequests(
    user: User,
    wbsnum: WbsNumber | undefined,
    organization: Organization,
    carId?: string
  ): Promise<ChangeRequest[]> {
    const currentDate = new Date();
    const fiveDaysAgo = new Date(currentDate.getTime() - 1000 * 60 * 60 * 24 * 5);
    const queryAnd = wbsnum
      ? [{ wbsElementId: (await validateWbsElement(wbsnum, organization)).wbsElementId }]
      : [
          { submitterId: user.userId },
          ...(carId ? [{ wbsElement: { OR: [{ project: { carId } }, { workPackage: { project: { carId } } }] } }] : [])
        ];

    const changeRequests = await prisma.change_Request.findMany({
      where: {
        organizationId: organization.organizationId,
        OR: [
          { currentReview: { is: { dateReviewed: { gte: fiveDaysAgo } } } },
          {
            type: { in: [CR_Type.ACTIVATION, CR_Type.STAGE_GATE, CR_Type.BUDGET] },
            dateSubmitted: { gte: fiveDaysAgo }
          }
        ],
        dateDeleted: null,
        AND: queryAnd
      },
      ...getManyChangeRequestQueryArgs(organization.organizationId)
    });

    return changeRequests.map(changeRequestManyTransformer);
  }

  /**
   * Reviews a change request: saves the review as its current review and, if it's accepted, applies its changes
   * @param reviewer the user reviewing it
   * @param crId the change request to review
   * @param accepted whether it's accepted
   * @param organization the organization the user is currently in
   * @param reviewNotes the reviewer's notes, if any
   * @param seenDateSubmitted when the version the reviewer was looking at was submitted. A resubmit moves dateSubmitted
   * forward, so if it no longer matches, the reviewer would be approving proposed changes they haven't seen
   * @returns the id of the reviewed change request
   */
  static async reviewChangeRequest(
    reviewer: User,
    crId: string,
    accepted: boolean,
    organization: Organization,
    reviewNotes?: string,
    seenDateSubmitted?: Date
  ): Promise<string> {
    const foundCR = await prisma.change_Request.findUnique({
      where: { crId },
      ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
    });

    if (!foundCR) throw new NotFoundException('Change Request', crId);
    if (foundCR.currentReview?.accepted) throw new HttpException(400, `This change request is already approved!`);
    if (foundCR.dateDeleted) throw new DeletedException('Change Request', crId);
    if (foundCR.wbsElement?.dateDeleted) throw new DeletedException('WBS Element', wbsPipe(foundCR.wbsElement));
    if (foundCR.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Change Request');

    const isHeadOrAdmin = await userHasPermission(reviewer.userId, organization.organizationId, isHead);

    if (reviewer.userId === foundCR.submitterId && !isHeadOrAdmin)
      throw new AccessDeniedException("You can't review your own change request!");

    if (foundCR.requestedReviewers.length > 0) {
      const isRequestedReviewer = foundCR.requestedReviewers.some((user) => user.userId === reviewer.userId);
      if (!isRequestedReviewer && !isHeadOrAdmin) {
        throw new AccessDeniedException('Only the requested reviewer or a head/admin can review this change request!');
      }
    } else if (!isHeadOrAdmin) {
      throw new AccessDeniedMemberException('review change requests');
    }

    // save the review and apply the changes together, so a failure leaves the CR unreviewed and reviewable again.
    // the review is saved first so validateChangeRequestAccepted, reading through tx, sees the CR as accepted
    const { updated, timelineChange } = await prisma.$transaction(
      async (tx) => {
        // lock the change request so a resubmit waits for this review, then read it again under the lock: what gets
        // applied is what it proposes now, never proposed changes a resubmit just replaced
        await tx.$queryRaw`SELECT "crId" FROM "Change_Request" WHERE "crId" = ${crId} FOR UPDATE`;
        const lockedCR = await tx.change_Request.findUniqueOrThrow({
          where: { crId },
          ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
        });

        if (lockedCR.dateDeleted) throw new DeletedException('Change Request', crId);
        if (lockedCR.currentReview?.accepted) throw new HttpException(400, `This change request is already approved!`);
        if (seenDateSubmitted && lockedCR.dateSubmitted.getTime() !== seenDateSubmitted.getTime())
          throw new HttpException(
            409,
            'This change request was edited and resubmitted while you were reviewing it. Reload the page to see the new version before reviewing.'
          );

        // every review is kept as its own row and becomes the CR's current review
        await createCurrentChangeRequestReview(
          {
            crId,
            reviewerId: reviewer.userId,
            accepted,
            reviewNotes,
            wbsProposedChangesId: lockedCR.wbsProposedChangesId
          },
          tx
        );

        const reviewedCR = await tx.change_Request.findUniqueOrThrow({
          where: { crId },
          include: {
            ...getChangeRequestQueryArgs(organization.organizationId).include,
            notificationSlackThreads: true
          }
        });

        let timelineChange: WorkPackageTimelineChange | undefined;
        if (accepted && lockedCR.type === CR_Type.STAGE_GATE) {
          timelineChange = await this.reviewStageGateChangeRequest(lockedCR, reviewer, new Date(), tx);
        } else if (lockedCR.type === CR_Type.ACTIVATION && lockedCR.activationChangeRequest && accepted) {
          timelineChange = await this.reviewActivationChangeRequest(lockedCR, reviewer, tx);
        } else if (lockedCR.type === CR_Type.BUDGET && lockedCR.budgetChangeRequest && accepted) {
          await this.reviewBudgetChangeRequest(lockedCR, reviewer, tx);
        } else if (lockedCR.type === CR_Type.STANDARD && accepted) {
          timelineChange = await this.reviewStandardChangeRequest(lockedCR, reviewer, organization, tx);
        }

        return { updated: reviewedCR, timelineChange };
      },
      // approving a standard CR can create a project and all its work packages, which takes longer than the 5 second default
      { timeout: 20000 }
    );

    await sendCRSubmitterReviewedNotification(updated, reviewNotes);
    await sendCrReviewedPopUp(foundCR, updated.submitter, accepted, organization.organizationId);
    await sendSlackCRStatusToThread(updated.notificationSlackThreads, foundCR.crId, foundCR.identifier, accepted);
    if (timelineChange) {
      // the review is already saved, so a failed notification is logged instead of failing the request
      try {
        await sendCascadeTimelineChangeNotification(timelineChange);
      } catch (error) {
        console.error(`Failed to send the cascade timeline notification for change request ${crId}:`, error);
      }
    }

    return updated.crId;
  }

  /**
   * Reviews a standard change request, applying wbs proposed changes if present
   * @param foundCR the change request to be reviewed
   * @param reviewer the user reviewing the change request
   * @param organization the organization the user is currently in
   * @param tx the transaction client to run the writes in
   */
  private static async reviewStandardChangeRequest(
    foundCR: Prisma.Change_RequestGetPayload<ChangeRequestWithProjectAndWorkPackageQueryArgs>,
    reviewer: User,
    organization: Organization,
    tx: PrismaTransactionClient
  ): Promise<WorkPackageTimelineChange | undefined> {
    if (!foundCR.wbsProposedChanges) return;

    const { wbsProposedChanges } = foundCR;
    const { workPackageProposedChanges, projectProposedChanges } = wbsProposedChanges;

    const associatedProject = foundCR.wbsElement?.project ?? null;
    const associatedWorkPackage = foundCR.wbsElement?.workPackage ?? null;

    // wbsNum of the project — needed when creating new work packages under a project CR
    const projectWbsNum: WbsNumber | null = associatedProject
      ? {
          carNumber: foundCR.wbsElement!.carNumber,
          projectNumber: foundCR.wbsElement!.projectNumber,
          workPackageNumber: foundCR.wbsElement!.workPackageNumber
        }
      : null;

    if (workPackageProposedChanges) {
      // CR is on a work package — either edit it or create it under the project
      await applyWorkPackageProposedChanges(
        wbsProposedChanges,
        workPackageProposedChanges,
        associatedWorkPackage ? null : projectWbsNum, // existingWbsNum only when creating new WP
        associatedWorkPackage,
        reviewer,
        foundCR.crId,
        organization,
        tx
      );

      // only an edit to an existing work package can move a timeline that others depend on
      if (associatedWorkPackage) {
        return ChangeRequestsService.timelineChangeOf(
          foundCR,
          associatedWorkPackage.startDate,
          associatedWorkPackage.duration,
          workPackageProposedChanges.startDate,
          workPackageProposedChanges.duration
        );
      }
    } else if (projectProposedChanges) {
      // CR is on a project — edit it or create it
      await applyProjectProposedChanges(
        wbsProposedChanges,
        projectProposedChanges,
        associatedProject,
        reviewer,
        foundCR.crId,
        foundCR.wbsElement?.carNumber ?? 0,
        organization,
        tx
      );
    }

    return undefined;
  }

  /**
   * Reviews the stage gate change request and automates any changes that are made
   * @param foundCR the change request to be reviewed
   * @param reviewer the user reviewing the change request
   * @param dateCompleted the date the work package was completed
   * @param tx the transaction client to run the writes in
   */
  static async reviewStageGateChangeRequest(
    foundCR: Prisma.Change_RequestGetPayload<ChangeRequestWithProjectAndWorkPackageQueryArgs>,
    reviewer: User,
    dateCompleted: Date,
    tx: PrismaTransactionClient
  ): Promise<WorkPackageTimelineChange | undefined> {
    if (!foundCR.wbsElement?.workPackage) {
      throw new HttpException(400, 'Stage gate can only be made on work packages!');
    }

    throwIfUncheckedDescriptionBullets(foundCR.wbsElement.descriptionBullets);

    const { workPackage } = foundCR.wbsElement;
    const shouldChangeStatus = foundCR.wbsElement.status !== WBS_Element_Status.COMPLETE;
    const changesList = [];

    if (dateCompleted < workPackage.startDate) {
      throw new HttpException(400, 'Date completed cannot be before the work package start date');
    }

    if (shouldChangeStatus) {
      changesList.push({
        changeRequestId: foundCR.crId,
        implementerId: reviewer.userId,
        detail: buildChangeDetail('status', foundCR.wbsElement.status, WBS_Element_Status.COMPLETE)
      });
    }

    // Calculate new duration from startDate to dateCompleted if provided
    const msPerWeek = 7 * 24 * 60 * 60 * 1000;
    const newDuration = Math.max(1, Math.round((dateCompleted.getTime() - workPackage.startDate.getTime()) / msPerWeek));

    if (newDuration !== workPackage.duration) {
      changesList.push({
        changeRequestId: foundCR.crId,
        implementerId: reviewer.userId,
        detail: buildChangeDetail('duration', workPackage.duration.toString(), newDuration.toString())
      });
    }

    await tx.work_Package.update({
      where: { wbsElementId: foundCR.wbsElement.wbsElementId },
      data: {
        duration: newDuration,
        wbsElement: {
          update: {
            status: WBS_Element_Status.COMPLETE,
            changes: { createMany: { data: changesList } }
          }
        }
      }
    });

    return ChangeRequestsService.timelineChangeOf(
      foundCR,
      workPackage.startDate,
      workPackage.duration,
      workPackage.startDate,
      newDuration
    );
  }

  /**
   * Reviews the activation change request and automates any changes that are made
   * @param foundCR the change request to be reviewed
   * @param reviewer the user reviewing the change request
   * @param tx the transaction client to run the writes in
   */
  static async reviewActivationChangeRequest(
    foundCR: Prisma.Change_RequestGetPayload<ChangeRequestWithProjectAndWorkPackageQueryArgs>,
    reviewer: User,
    tx: PrismaTransactionClient
  ): Promise<WorkPackageTimelineChange | undefined> {
    const { activationChangeRequest } = foundCR;
    if (!activationChangeRequest) throw new HttpException(400, 'No activation change request found!');

    const workPackage = foundCR.wbsElement?.workPackage;
    // the start date is a calendar date, so it's compared and saved as that day at UTC midnight, the same on any server
    // timezone. the dates read in aren't changed, so the save, the change log and the notification all agree
    const proposedStartDate = activationChangeRequest.startDate;
    const newStartDate = new Date(
      Date.UTC(proposedStartDate.getUTCFullYear(), proposedStartDate.getUTCMonth(), proposedStartDate.getUTCDate())
    );

    const shouldUpdateProjLead = activationChangeRequest.leadId !== foundCR.wbsElement?.leadId;
    const shouldUpdateProjManager = activationChangeRequest.managerId !== foundCR.wbsElement?.managerId;
    const shouldChangeStartDate = !workPackage || !isSameDayUTC(newStartDate, workPackage.startDate);
    const changes = [];

    if (shouldUpdateProjLead) {
      const oldPL = await getUserFullName(foundCR.wbsElement?.leadId ?? null);
      const newPL = await getUserFullName(activationChangeRequest.leadId);
      changes.push({
        changeRequestId: foundCR.crId,
        implementerId: reviewer.userId,
        wbsElementId: foundCR.wbsElementId,
        detail: buildChangeDetail('Project Lead', oldPL, newPL)
      });
    }

    if (shouldUpdateProjManager) {
      const oldPM = await getUserFullName(foundCR.wbsElement?.managerId ?? null);
      const newPM = await getUserFullName(activationChangeRequest.managerId);
      changes.push({
        changeRequestId: foundCR.crId,
        implementerId: reviewer.userId,
        wbsElementId: foundCR.wbsElementId,
        detail: buildChangeDetail('Project Manager', oldPM, newPM)
      });
    }

    if (shouldChangeStartDate) {
      changes.push({
        changeRequestId: foundCR.crId,
        implementerId: reviewer.userId,
        wbsElementId: foundCR.wbsElementId,
        detail: buildChangeDetail(
          'Start Date',
          workPackage ? formatDateOnly(workPackage.startDate) : 'null',
          formatDateOnly(newStartDate)
        )
      });
    }

    changes.push({
      changeRequestId: foundCR.crId,
      implementerId: reviewer.userId,
      wbsElementId: foundCR.wbsElementId,
      detail: buildChangeDetail('status', foundCR.wbsElement?.status ?? '', WBS_Element_Status.ACTIVE)
    });

    await tx.change.createMany({ data: changes });

    await tx.wBS_Element.update({
      where: { wbsElementId: foundCR.wbsElementId ?? '' },
      data: {
        leadId: activationChangeRequest.leadId,
        managerId: activationChangeRequest.managerId,
        workPackage: { update: { startDate: newStartDate } },
        status: WBS_Element_Status.ACTIVE
      }
    });

    if (!workPackage) return undefined;
    return ChangeRequestsService.timelineChangeOf(
      foundCR,
      workPackage.startDate,
      workPackage.duration,
      newStartDate,
      workPackage.duration
    );
  }

  /**
   * Reviews the budget change request and automates any changes that are made
   * @param foundCR the change request to be reviewed
   * @param reviewer the user reviewing the change request
   * @param tx the transaction client to run the writes in
   */
  static async reviewBudgetChangeRequest(
    foundCR: Prisma.Change_RequestGetPayload<ChangeRequestWithProjectAndWorkPackageQueryArgs>,
    reviewer: User,
    tx: PrismaTransactionClient
  ): Promise<void> {
    const { budgetChangeRequest } = foundCR;
    if (!budgetChangeRequest) throw new HttpException(400, 'No budget change request found!');
    if (!foundCR.accountCode) {
      throw new HttpException(400, 'Budget changes can only be made on categories and account codes!');
    }

    if (foundCR.category) {
      const changesList = [];
      changesList.push({
        changeRequestId: foundCR.crId,
        implementerId: reviewer.userId,
        detail: buildChangeDetail(
          'budget',
          foundCR.category.budget.toString(),
          budgetChangeRequest.proposedBudget.toString()
        )
      });

      await tx.change.createMany({ data: changesList });

      await tx.reimbursement_Product_Other_Reason.update({
        where: { otherReimbursementProductReasonId: foundCR.categoryId ?? '' },
        data: { budget: budgetChangeRequest.proposedBudget }
      });
    }

    const changesList = [];
    changesList.push({
      changeRequestId: foundCR.crId,
      implementerId: reviewer.userId,
      detail: buildChangeDetail(
        'budget',
        foundCR.accountCode.amount ? foundCR.accountCode.amount.toString() : '',
        budgetChangeRequest.proposedBudget.toString()
      )
    });

    await tx.change.createMany({ data: changesList });

    await tx.account_Code.update({
      where: { accountCodeId: foundCR.accountCodeId ?? '' },
      data: { amount: budgetChangeRequest.proposedBudget }
    });
  }

  /**
   * Validates and creates an activation change request
   * @param submitter The user creating the cr
   * @param carNumber the car number for the wbs element
   * @param projectNumber the project number for the wbs element
   * @param workPackageNumber the work package number for the wbs element
   * @param leadId the id of the project lead
   * @param managerId the id of the project manager
   * @param startDate the start date of the work package/project
   * @param confirmDetails whether or not to confirm
   * @param organization the organization the user is currently in
   * @returns the id of the created cr
   */
  static async createActivationChangeRequest(
    submitter: User,
    carNumber: number,
    projectNumber: number,
    workPackageNumber: number,
    leadId: string,
    managerId: string,
    startDate: Date,
    confirmDetails: boolean,
    organization: Organization
  ): Promise<string> {
    if (await userHasPermission(submitter.userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('create activation change requests');

    const wbsElement = await prisma.wBS_Element.findUnique({
      where: {
        wbsNumber: { carNumber, projectNumber, workPackageNumber, organizationId: organization.organizationId }
      },
      include: {
        changeRequests: { where: { dateDeleted: null }, include: { changes: true } }
      }
    });

    if (!wbsElement) throw new NotFoundException('WBS Element', wbsPipe({ carNumber, projectNumber, workPackageNumber }));
    if (wbsElement.dateDeleted)
      throw new DeletedException('WBS Element', wbsPipe({ carNumber, projectNumber, workPackageNumber }));

    await validateNoUnreviewedOpenCRs(wbsElement.wbsElementId);

    const workPackage = await prisma.work_Package.findFirst({
      where: { wbsElementId: wbsElement.wbsElementId }
    });

    const { changeRequests } = wbsElement;
    if (!allChangeRequestsReviewed(changeRequests)) {
      throw new HttpException(
        400,
        `Please resolve all change requests related to ${wbsPipe({ carNumber, projectNumber, workPackageNumber })} - ${wbsElement.name} before proceeding`
      );
    }

    const numChanges = await prisma.change_Request.count({
      where: { organizationId: organization.organizationId }
    });
    const blockingCount = workPackage
      ? await prisma.work_Package.count({
          where: {
            blockedBy: { some: { wbsElementId: wbsElement.wbsElementId } },
            wbsElement: { dateDeleted: null, status: { not: WBS_Element_Status.COMPLETE } }
          }
        })
      : null;

    // create the CR and apply the activation together, so a failure doesn't leave an unapplied CR behind
    const { createdCR, timelineChange } = await prisma.$transaction(async (tx) => {
      const cr = await tx.change_Request.create({
        data: {
          submitter: { connect: { userId: submitter.userId } },
          wbsElement: { connect: { wbsElementId: wbsElement.wbsElementId } },
          type: CR_Type.ACTIVATION,
          activationChangeRequest: {
            create: {
              lead: { connect: { userId: leadId } },
              manager: { connect: { userId: managerId } },
              startDate: new Date(startDate),
              confirmDetails
            }
          },
          organization: { connect: { organizationId: organization.organizationId } },
          identifier: numChanges + 1,
          snapshotBlockingCount: blockingCount,
          snapshotStartDate: workPackage ? workPackage.startDate : null,
          snapshotDuration: workPackage ? workPackage.duration : null
        },
        ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
      });

      // activations apply as soon as they're submitted, so the submitter's approval is kept as its review
      await createCurrentChangeRequestReview(
        {
          crId: cr.crId,
          reviewerId: submitter.userId,
          accepted: true,
          reviewNotes: 'Auto-approved: activation change requests apply when submitted'
        },
        tx
      );

      const timelineChange = await ChangeRequestsService.reviewActivationChangeRequest(cr, submitter, tx);

      return { createdCR: cr, timelineChange };
    });

    const teams = createdCR.wbsElement?.workPackage?.project.teams;
    if (teams && teams.length > 0) {
      const notifications: { channelId: string; ts: string }[] = await sendAndGetSlackCRNotifications(
        teams,
        createdCR,
        submitter,
        wbsElement,
        createdCR.wbsElement?.workPackage?.project.wbsElement.name || ''
      );
      await addSlackThreadsToChangeRequest(createdCR.crId, notifications);
    }

    if (createdCR.wbsElement?.workPackage) {
      const inBuffer = isWithinBuffer(
        createdCR.wbsElement?.workPackage?.startDate,
        new Date(startDate),
        organization.activationBufferDays
      );
      if (!inBuffer && teams) {
        await sendActivationStartDateChangedNotification(
          teams,
          leadId,
          managerId,
          new Date(startDate),
          createdCR.wbsElement?.workPackage?.startDate,
          wbsPipe(createdCR.wbsElement),
          createdCR.wbsElement?.name
        );
      }
    }

    if (
      timelineChange &&
      !isWithinBuffer(timelineChange.oldStartDate, timelineChange.newStartDate, organization.activationBufferDays)
    ) {
      try {
        await sendCascadeTimelineChangeNotification(timelineChange);
      } catch (error) {
        console.error(`Failed to send the cascade timeline notification for change request ${createdCR.crId}:`, error);
      }
    }

    return createdCR.crId;
  }

  /**
   * Validates and creates a stage gate change request
   * @param submitter The user creating the cr
   * @param carNumber the car number for the wbs element
   * @param projectNumber the project number for the wbs element
   * @param workPackageNumber the work package number for the wbs element
   * @param confirmDone whether or not to confirm
   * @param organization the organization the user is currently in
   * @returns the id of the created cr
   */
  static async createStageGateChangeRequest(
    submitter: User,
    carNumber: number,
    projectNumber: number,
    workPackageNumber: number,
    confirmDone: boolean,
    dateCompleted: Date,
    organization: Organization
  ): Promise<string> {
    if (await userHasPermission(submitter.userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('create stage gate change requests');

    const wbsElement = await prisma.wBS_Element.findUnique({
      where: {
        wbsNumber: { carNumber, projectNumber, workPackageNumber, organizationId: organization.organizationId }
      },
      include: {
        workPackage: true,
        descriptionBullets: true,
        changeRequests: { where: { dateDeleted: null }, include: { changes: true } }
      }
    });

    if (!wbsElement) throw new NotFoundException('WBS Element', `${carNumber}.${projectNumber}.${workPackageNumber}`);
    if (wbsElement.dateDeleted)
      throw new DeletedException('WBS Element', wbsPipe({ carNumber, projectNumber, workPackageNumber }));

    await validateNoUnreviewedOpenCRs(wbsElement.wbsElementId);

    if (wbsElement.workPackage) {
      throwIfUncheckedDescriptionBullets(wbsElement.descriptionBullets);
    }

    const { workPackage } = wbsElement;

    const { changeRequests } = wbsElement;
    if (!allChangeRequestsReviewed(changeRequests)) {
      throw new HttpException(
        400,
        `Please resolve all change requests related to ${wbsPipe({ carNumber, projectNumber, workPackageNumber })} - ${wbsElement.name} before proceeding`
      );
    }

    const blockingCount = workPackage
      ? await prisma.work_Package.count({
          where: {
            blockedBy: { some: { wbsElementId: wbsElement.wbsElementId } },
            wbsElement: { dateDeleted: null, status: { not: WBS_Element_Status.COMPLETE } }
          }
        })
      : null;

    const numChangeRequests = await prisma.change_Request.count({
      where: { organizationId: organization.organizationId }
    });

    const { createdChangeRequest, timelineChange } = await prisma.$transaction(async (tx) => {
      const cr = await tx.change_Request.create({
        data: {
          submitter: { connect: { userId: submitter.userId } },
          wbsElement: { connect: { wbsElementId: wbsElement.wbsElementId } },
          type: CR_Type.STAGE_GATE,
          stageGateChangeRequest: {
            create: { leftoverBudget: 0, confirmDone }
          },
          organization: { connect: { organizationId: organization.organizationId } },
          identifier: numChangeRequests + 1,
          snapshotBlockingCount: blockingCount,
          snapshotStartDate: workPackage ? workPackage.startDate : null,
          snapshotDuration: workPackage ? workPackage.duration : null
        },
        ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
      });

      // stage gates apply as soon as they're submitted, so the submitter's approval is kept as its review
      await createCurrentChangeRequestReview(
        {
          crId: cr.crId,
          reviewerId: submitter.userId,
          accepted: true,
          reviewNotes: 'Auto-approved: stage gate change requests apply when submitted'
        },
        tx
      );

      const timelineChange = await ChangeRequestsService.reviewStageGateChangeRequest(cr, submitter, dateCompleted, tx);

      return { createdChangeRequest: cr, timelineChange };
    });

    const teams = createdChangeRequest.wbsElement?.workPackage?.project.teams;
    if (teams && teams.length > 0) {
      const notifications: { channelId: string; ts: string }[] = await sendAndGetSlackCRNotifications(
        teams,
        createdChangeRequest,
        submitter,
        wbsElement,
        createdChangeRequest.wbsElement?.workPackage?.project.wbsElement.name || ''
      );
      await addSlackThreadsToChangeRequest(createdChangeRequest.crId, notifications);
    }

    if (timelineChange) {
      try {
        await sendCascadeTimelineChangeNotification(timelineChange);
      } catch (error) {
        console.error(
          `Failed to send the cascade timeline notification for change request ${createdChangeRequest.crId}:`,
          error
        );
      }
    }

    return createdChangeRequest.crId;
  }

  /**
   * Validates and creates a budget change request
   * @param submitter The user creating the cr
   * @param proposedBudget the proposed budget
   * @param organization the organization the user is currently in
   * @param otherReasonId the id of the other reason/category to change budget of
   * @param accountCodeId the id of the account code to change budget of
   * @returns the created change request
   */
  static async createBudgetChangeRequest(
    submitter: User,
    proposedBudget: number,
    organization: Organization,
    otherReasonId?: string,
    accountCodeId?: string
  ): Promise<ChangeRequest | ActivationChangeRequest | StageGateChangeRequest | BudgetChangeRequest> {
    if (await userHasPermission(submitter.userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('create budget change requests');

    let createdChangeRequest;

    if (otherReasonId) {
      const category = await prisma.reimbursement_Product_Other_Reason.findUnique({
        where: { otherReimbursementProductReasonId: otherReasonId },
        include: { changeRequests: { where: { dateDeleted: null }, include: { changes: true } } }
      });

      if (!category) throw new NotFoundException('Reimbursement Product Other Reason', otherReasonId);
      if (category.dateDeleted) throw new DeletedException('Reimbursement Product Other Reason', otherReasonId);

      await validateNoUnreviewedOpenOtherReasonCRs(category.otherReimbursementProductReasonId);

      const { changeRequests } = category;
      if (!allChangeRequestsReviewed(changeRequests)) {
        throw new HttpException(
          400,
          `Please resolve all change requests related to ${otherReasonId} - ${category.name} before proceeding`
        );
      }

      const numChangeRequests = await prisma.change_Request.count({
        where: { organizationId: organization.organizationId }
      });

      createdChangeRequest = await prisma.change_Request.create({
        data: {
          submitter: { connect: { userId: submitter.userId } },
          category: { connect: { otherReimbursementProductReasonId: otherReasonId } },
          type: CR_Type.BUDGET,
          budgetChangeRequest: { create: { proposedBudget } },
          organization: { connect: { organizationId: organization.organizationId } },
          identifier: numChangeRequests + 1,
          snapshotBudget: category.budget
        },
        ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
      });

      const financeTeams = await prisma.team.findMany({
        where: { financeTeam: true, organizationId: organization.organizationId }
      });

      if (financeTeams && financeTeams.length > 0) {
        const notifications: { channelId: string; ts: string }[] = await sendAndGetSlackCRNotifications(
          financeTeams,
          createdChangeRequest,
          submitter,
          undefined,
          undefined,
          category
        );
        await addSlackThreadsToChangeRequest(createdChangeRequest.crId, notifications);
      }
    } else if (accountCodeId) {
      const accountCode = await prisma.account_Code.findUnique({
        where: { accountCodeId },
        include: { changeRequests: { where: { dateDeleted: null }, include: { changes: true } } }
      });

      if (!accountCode) throw new NotFoundException('Account Code', accountCodeId);
      if (accountCode.dateDeleted) throw new DeletedException('Account Code', accountCodeId);

      await validateNoUnreviewedOpenAccountCodeCRs(accountCode.accountCodeId);

      const { changeRequests } = accountCode;
      if (!allChangeRequestsReviewed(changeRequests)) {
        throw new HttpException(400, `Please resolve all change requests related to ${accountCode.name} before proceeding`);
      }

      const numChangeRequests = await prisma.change_Request.count({
        where: { organizationId: organization.organizationId }
      });

      createdChangeRequest = await prisma.change_Request.create({
        data: {
          submitter: { connect: { userId: submitter.userId } },
          accountCode: { connect: { accountCodeId } },
          type: CR_Type.BUDGET,
          budgetChangeRequest: { create: { proposedBudget } },
          organization: { connect: { organizationId: organization.organizationId } },
          identifier: numChangeRequests + 1,
          snapshotBudget: accountCode.amount
        },
        ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
      });

      const financeTeams = await prisma.team.findMany({
        where: { financeTeam: true, organizationId: organization.organizationId }
      });

      if (financeTeams && financeTeams.length > 0) {
        const notifications: { channelId: string; ts: string }[] = await sendAndGetSlackCRNotifications(
          financeTeams,
          createdChangeRequest,
          submitter,
          undefined,
          undefined,
          undefined,
          accountCode
        );
        await addSlackThreadsToChangeRequest(createdChangeRequest.crId, notifications);
      }
    }

    if (!createdChangeRequest) {
      throw new HttpException(400, 'No account code or category provided');
    }

    return changeRequestTransformer(createdChangeRequest);
  }

  /**
   * Validates and creates a standard change request
   * @param submitter The user creating the cr
   * @param carNumber the car number for the wbs element
   * @param projectNumber the project number for the wbs element
   * @param workPackageNumber the work package number for the wbs element
   * @param why the reason for the change
   * @param organization the organization the user is currently in
   * @param requestedReviewerId optional id of the requested reviewer
   * @param projectProposedChanges optional project proposed changes
   * @param workPackageProposedChanges optional work package proposed changes
   * @returns the created standard change request
   */
  static async createStandardChangeRequest(
    submitter: User,
    carNumber: number,
    projectNumber: number,
    workPackageNumber: number,
    why: string,
    organization: Organization,
    requestedReviewerId?: string,
    projectProposedChanges?: ProjectProposedChangesCreateArgs,
    workPackageProposedChanges?: WorkPackageProposedChangesCreateArgs
  ): Promise<StandardChangeRequest> {
    if (await userHasPermission(submitter.userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('create standard change requests');

    const wbsElement = await prisma.wBS_Element.findUnique({
      where: {
        wbsNumber: { carNumber, projectNumber, workPackageNumber, organizationId: organization.organizationId }
      },
      include: {
        links: { where: { dateDeleted: null }, include: { linkType: { select: { name: true } } } },
        project: { select: { budget: true, summary: true } },
        workPackage: { select: { startDate: true, duration: true, stage: true } },
        descriptionBullets: {
          where: { dateDeleted: null },
          include: { descriptionBulletType: { select: { name: true } } }
        }
      }
    });

    if (!wbsElement) throw new NotFoundException('WBS Element', `${carNumber}.${projectNumber}.${workPackageNumber}`);
    if (wbsElement.dateDeleted)
      throw new DeletedException('WBS Element', wbsPipe({ carNumber, projectNumber, workPackageNumber }));
    if (wbsElement.organizationId !== organization.organizationId) throw new InvalidOrganizationException('WBS Element');

    if (requestedReviewerId) {
      const reviewer = await prisma.user.findUnique({ where: { userId: requestedReviewerId } });
      if (!reviewer) throw new NotFoundException('User', requestedReviewerId);
    }

    if (
      projectNumber !== 0 &&
      !(projectProposedChanges && projectProposedChanges.workPackageProposedChanges.length === 0) &&
      !(isProjectWbs(wbsElement) && workPackageProposedChanges)
    ) {
      await validateNoUnreviewedOpenCRs(wbsElement.wbsElementId);
    }

    const numChangeRequests = await prisma.change_Request.count({
      where: { organizationId: organization.organizationId }
    });

    const snapshot = await ChangeRequestsService.getStandardChangeRequestSnapshot(
      wbsElement.wbsElementId,
      wbsElement.project?.budget
    );

    // create the CR and its proposed changes together, so a failed validation doesn't leave an empty CR behind
    const createdCR = await prisma.$transaction(
      async (tx) => {
        const cr = await tx.change_Request.create({
          data: {
            submitter: { connect: { userId: submitter.userId } },
            wbsElement: { connect: { wbsElementId: wbsElement.wbsElementId } },
            type: CR_Type.STANDARD,
            why,
            ...(requestedReviewerId && {
              requestedReviewers: { connect: { userId: requestedReviewerId } }
            }),
            organization: { connect: { organizationId: organization.organizationId } },
            identifier: numChangeRequests + 1,
            ...snapshot
          },
          include: {
            wbsElement: {
              include: {
                project: { include: { teams: true, wbsElement: true } },
                workPackage: { include: { project: { include: { teams: true, wbsElement: true } } } }
              }
            }
          }
        });

        await ChangeRequestsService.createWbsProposedChanges(
          tx,
          cr.crId,
          submitter,
          organization,
          wbsElement.status,
          wbsElement.workPackage,
          carNumber,
          projectNumber,
          workPackageNumber,
          projectProposedChanges,
          workPackageProposedChanges
        );

        return cr;
      },
      // validating a project's proposed changes checks every work package in it, which can take a while
      { timeout: 20000 }
    );

    const project = createdCR.wbsElement?.workPackage?.project || createdCR.wbsElement?.project;
    const teams = project?.teams;
    if (teams && teams.length > 0) {
      const diffText = buildCRDiff(wbsElement, projectProposedChanges ?? workPackageProposedChanges);
      await sendStandardCRCreatedNotification(
        createdCR,
        wbsElement.name,
        project.wbsElement.name,
        submitter,
        teams,
        why,
        requestedReviewerId,
        diffText
      );
    }

    const finishedCR = await prisma.change_Request.findUnique({
      where: { crId: createdCR.crId },
      ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
    });

    if (!finishedCR) throw new NotFoundException('Change Request', createdCR.crId);

    return changeRequestTransformer(finishedCR) as StandardChangeRequest;
  }

  /**
   * Captures the work package's timeline, how many work packages it blocks, and the project's budget at the moment a
   * standard change request is submitted, so its triage score compares against what the CR was based on
   * @param wbsElementId the wbs element the change request is on
   * @param projectBudget the project's budget, if the change request is on a project
   * @returns the snapshot columns to save on the change request
   */
  private static async getStandardChangeRequestSnapshot(wbsElementId: string, projectBudget?: number) {
    const workPackage = await prisma.work_Package.findFirst({
      where: { wbsElementId }
    });

    const blockingCount = workPackage
      ? await prisma.work_Package.count({
          where: {
            blockedBy: { some: { wbsElementId } },
            wbsElement: { dateDeleted: null, status: { not: WBS_Element_Status.COMPLETE } }
          }
        })
      : null;

    return {
      snapshotBlockingCount: blockingCount,
      snapshotStartDate: workPackage ? workPackage.startDate : null,
      snapshotDuration: workPackage ? workPackage.duration : null,
      snapshotBudget: projectBudget ?? null
    };
  }

  /**
   * Validates and creates the proposed changes for a standard change request and links them to it
   * @param tx the transaction client to write with
   * @param crId the change request to attach the proposed changes to
   * @param submitter the user creating the proposed changes
   * @param organization the organization the user is currently in
   * @param currentStatus the status of the WBS element the CR is on
   * @param currentWorkPackage the current timeline of the work package the CR is on, if it is on one
   * @param carNumber the car number of the WBS element, which blockers must be on
   * @param projectNumber the project number of the WBS element
   * @param workPackageNumber the work package number of the WBS element
   * @param projectProposedChanges optional project proposed changes
   * @param workPackageProposedChanges optional work package proposed changes
   */
  private static async createWbsProposedChanges(
    tx: PrismaTransactionClient,
    crId: string,
    submitter: User,
    organization: Organization,
    currentStatus: WBS_Element_Status,
    currentWorkPackage: { startDate: Date; duration: number } | null,
    carNumber: number,
    projectNumber: number,
    workPackageNumber: number,
    projectProposedChanges?: ProjectProposedChangesCreateArgs,
    workPackageProposedChanges?: WorkPackageProposedChangesCreateArgs
  ): Promise<void> {
    if (projectProposedChanges && workPackageProposedChanges) {
      throw new HttpException(400, "Change Request can't be on both a project and a work package");
    } else if (projectProposedChanges) {
      const {
        name,
        leadId,
        managerId,
        links,
        budget,
        summary,
        teamIds,
        descriptionBullets,
        workPackageProposedChanges: wpChanges,
        carNumber: proposedCarNumber
      } = projectProposedChanges;

      // approval creates the project and its new work packages on the change request's car (the car itself for a new
      // project, the project's car otherwise), so nested blockers are checked against that car
      if (proposedCarNumber !== undefined && proposedCarNumber !== carNumber)
        throw new HttpException(400, "The proposed car doesn't match the car this change request is on");

      const validationResult = await validateProposedChangesFields(
        projectProposedChanges,
        links,
        descriptionBullets,
        [],
        wpChanges,
        organization.organizationId,
        carNumber,
        leadId,
        managerId
      );

      for (const teamId of teamIds) {
        const team = await tx.team.findUnique({ where: { teamId } });
        if (!team) throw new NotFoundException('Team', teamId);
        if (team.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team');
      }

      const isCreatingNewProject = projectNumber === 0;

      const changes = await tx.wbs_Proposed_Changes.create({
        data: {
          changeRequest: { connect: { crId } },
          name,
          status: isCreatingNewProject ? WBS_Element_Status.INACTIVE : currentStatus,
          links: {
            create: validationResult.links.map((linkInfo) => ({
              url: linkInfo.url,
              linkTypeId: linkInfo.linkType.id,
              creatorId: submitter.userId
            }))
          },
          proposedDescriptionBulletChanges: {
            create: validationResult.descriptionBullets.map((bullet) => ({
              detail: bullet.detail,
              descriptionBulletType: { connect: { id: bullet.descriptionBulletType.id } }
            }))
          },
          projectProposedChanges: {
            create: {
              budget,
              summary,
              teams: { connect: teamIds.map((teamId) => ({ teamId })) },
              workPackageProposedChanges: {
                create: validationResult.workPackageProposedChanges.map((workPackage) => ({
                  wbsProposedChanges: {
                    create: {
                      name: workPackage.originalElement.name,
                      status: WBS_Element_Status.INACTIVE,
                      proposedDescriptionBulletChanges: {
                        create: workPackage.descriptionBullets.map((bullet) => ({
                          detail: bullet.detail,
                          descriptionBulletType: { connect: { id: bullet.descriptionBulletType.id } }
                        }))
                      },
                      leadId: workPackage.originalElement.leadId,
                      managerId: workPackage.originalElement.managerId
                    }
                  },
                  duration: workPackage.originalElement.duration,
                  startDate: new Date(workPackage.originalElement.startDate),
                  stage: workPackage.originalElement.stage,
                  blockedBy: {
                    connect: workPackage.validatedBlockedBys.map((wbsEl) => ({
                      wbsNumber: {
                        carNumber: wbsEl.carNumber,
                        projectNumber: wbsEl.projectNumber,
                        workPackageNumber: wbsEl.workPackageNumber,
                        organizationId: organization.organizationId
                      }
                    }))
                  }
                }))
              }
            }
          }
        }
      });

      await tx.wbs_Proposed_Changes.update({
        where: { wbsProposedChangesId: changes.wbsProposedChangesId },
        data: {
          leadId,
          managerId,
          projectProposedChanges: { update: { carId: validationResult.carId } }
        }
      });
    } else if (workPackageProposedChanges) {
      const { name, leadId, managerId, duration, startDate, stage, descriptionBullets, blockedBy } =
        workPackageProposedChanges;

      const validationResult = await validateProposedChangesFields(
        workPackageProposedChanges,
        workPackageProposedChanges.links,
        descriptionBullets,
        blockedBy,
        [],
        organization.organizationId,
        carNumber,
        leadId,
        managerId
      );

      const isCreatingNewWorkPackage = workPackageNumber === 0;

      // the unmarked blocker checkbox only counts if the timeline actually changed
      const timelineChanged =
        !!currentWorkPackage &&
        (!isSameDayUTC(new Date(startDate), currentWorkPackage.startDate) || duration !== currentWorkPackage.duration);

      const changes = await tx.wbs_Proposed_Changes.create({
        data: {
          changeRequest: { connect: { crId } },
          name,
          status: isCreatingNewWorkPackage ? WBS_Element_Status.INACTIVE : currentStatus,
          proposedDescriptionBulletChanges: {
            create: validationResult.descriptionBullets.map((bullet) => ({
              detail: bullet.detail,
              descriptionBulletType: { connect: { id: bullet.descriptionBulletType.id } }
            }))
          },
          links: {
            create: validationResult.links.map((linkInfo) => ({
              url: linkInfo.url,
              linkTypeId: linkInfo.linkType.id,
              creatorId: submitter.userId
            }))
          },
          ...(leadId && { lead: { connect: { userId: leadId } } }),
          ...(managerId && { manager: { connect: { userId: managerId } } }),
          workPackageProposedChanges: {
            create: {
              duration,
              startDate: new Date(startDate),
              stage,
              timelineChangeFromUnmarkedBlocker:
                timelineChanged && (workPackageProposedChanges.timelineChangeFromUnmarkedBlocker ?? false),
              blockedBy: {
                connect: validationResult.validatedBlockedBys.map((wbsNumber) => ({
                  wbsNumber: {
                    carNumber: wbsNumber.carNumber,
                    projectNumber: wbsNumber.projectNumber,
                    workPackageNumber: wbsNumber.workPackageNumber,
                    organizationId: organization.organizationId
                  }
                }))
              }
            }
          }
        }
      });

      await tx.wbs_Proposed_Changes.update({
        where: { wbsProposedChangesId: changes.wbsProposedChangesId },
        data: { leadId, managerId }
      });
    }
  }

  /**
   * Lets the creator of a declined standard change request edit it and resubmit it for review.
   * Reopens the same CR (same identifier and Slack threads) by clearing its current review. The decline was already
   * saved in its review history when it was reviewed, along with the proposed changes it declined.
   * Re-notifies the requested reviewers, or the reviewer who declined it if none were requested.
   * @param submitter the user resubmitting (must be the CR's creator)
   * @param crId the id of the declined change request
   * @param why the edited reason for the change
   * @param organization the organization the user is currently in
   * @param projectProposedChanges optional edited project proposed changes
   * @param workPackageProposedChanges optional edited work package proposed changes
   * @throws AccessDeniedGuestException if the submitter is a guest
   * @throws AccessDeniedException if the submitter is not the CR's creator
   * @throws HttpException if the CR is not a standard CR, was not declined, or the edited changes are the wrong kind
   */
  static async resubmitChangeRequest(
    submitter: User,
    crId: string,
    why: string,
    organization: Organization,
    projectProposedChanges?: ProjectProposedChangesCreateArgs,
    workPackageProposedChanges?: WorkPackageProposedChangesCreateArgs
  ): Promise<void> {
    if (await userHasPermission(submitter.userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('resubmit change requests');

    // only what the notifications need: the user to send the pop-up to, and the slack id to ping
    const reviewerSelect = { userId: true, userSettings: { select: { slackId: true } } } satisfies Prisma.UserSelect;

    const foundCR = await prisma.change_Request.findUnique({
      where: { crId },
      select: {
        crId: true,
        identifier: true,
        organizationId: true,
        submitterId: true,
        type: true,
        dateDeleted: true,
        wbsProposedChangesId: true,
        requestedReviewers: { select: reviewerSelect },
        // the decline being resubmitted, already kept in the CR's review history
        currentReview: { select: { accepted: true, reviewer: { select: reviewerSelect } } },
        wbsElement: {
          select: {
            wbsElementId: true,
            carNumber: true,
            projectNumber: true,
            workPackageNumber: true,
            status: true,
            dateDeleted: true,
            project: { select: { budget: true } },
            workPackage: { select: { startDate: true, duration: true } }
          }
        },
        wbsProposedChanges: {
          select: {
            projectProposedChanges: { select: { _count: { select: { workPackageProposedChanges: true } } } },
            workPackageProposedChanges: { select: { workPackageProposedChangesId: true } }
          }
        }
      }
    });

    if (!foundCR) throw new NotFoundException('Change Request', crId);
    if (foundCR.dateDeleted) throw new DeletedException('Change Request', crId);
    if (foundCR.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Change Request');
    if (foundCR.submitterId !== submitter.userId)
      throw new AccessDeniedException('Only the creator of this change request can resubmit it');
    if (foundCR.type !== CR_Type.STANDARD) throw new HttpException(400, 'Only standard change requests can be resubmitted');

    const { currentReview, wbsElement } = foundCR;
    if (!currentReview || currentReview.accepted)
      throw new HttpException(400, 'Only declined change requests can be resubmitted');
    if (!wbsElement) throw new HttpException(400, 'This change request is not attached to a WBS element');
    if (wbsElement.dateDeleted) throw new DeletedException('WBS Element', wbsPipe(wbsElement));

    const currentChanges = foundCR.wbsProposedChanges;

    if (wbsElement.workPackageNumber !== 0 && projectProposedChanges)
      throw new HttpException(400, 'A change request on a work package can only propose work package changes');
    if (currentChanges?.workPackageProposedChanges && projectProposedChanges)
      throw new HttpException(
        400,
        'This change request proposes work package changes, so it can only be resubmitted with those'
      );
    if (currentChanges?.projectProposedChanges && workPackageProposedChanges)
      throw new HttpException(400, 'This change request proposes project changes, so it can only be resubmitted with those');

    // when only why is edited the CR keeps its current proposed changes, so the exemption is decided from those
    const sendsNewChanges = !!projectProposedChanges || !!workPackageProposedChanges;
    const isProjectChangeWithoutNewWorkPackages = sendsNewChanges
      ? projectProposedChanges?.workPackageProposedChanges.length === 0
      : currentChanges?.projectProposedChanges?._count.workPackageProposedChanges === 0;
    const isWorkPackageChangeOnProject =
      isProjectWbs(wbsElement) &&
      (sendsNewChanges ? !!workPackageProposedChanges : !!currentChanges?.workPackageProposedChanges);

    // same open-CR check as createStandardChangeRequest, but this CR isn't counted, so any other open one blocks it
    if (wbsElement.projectNumber !== 0 && !isProjectChangeWithoutNewWorkPackages && !isWorkPackageChangeOnProject) {
      await validateNoUnreviewedOpenCRs(wbsElement.wbsElementId, crId);
    }

    const snapshot = await ChangeRequestsService.getStandardChangeRequestSnapshot(
      wbsElement.wbsElementId,
      wbsElement.project?.budget
    );

    const { notificationSlackThreads } = await prisma.$transaction(
      async (tx) => {
        // clearing the current review reopens it; the decline stays in its review history.
        // only reopen it while its current review is still the decline, so two resubmits at the same time can't both go through
        const { count } = await tx.change_Request.updateMany({
          where: { crId, currentReview: { is: { accepted: false } }, dateDeleted: null },
          data: {
            why,
            dateSubmitted: new Date(),
            currentReviewId: null,
            ...snapshot
          }
        });
        if (count === 0) throw new HttpException(400, 'Only declined change requests can be resubmitted');

        if (sendsNewChanges) {
          // creating the new proposed changes repoints the CR at them
          await ChangeRequestsService.createWbsProposedChanges(
            tx,
            crId,
            submitter,
            organization,
            wbsElement.status,
            wbsElement.workPackage,
            wbsElement.carNumber,
            wbsElement.projectNumber,
            wbsElement.workPackageNumber,
            projectProposedChanges,
            workPackageProposedChanges
          );

          // soft-delete the old proposed changes, which are no longer linked to the CR but stay on the review
          if (foundCR.wbsProposedChangesId) {
            await tx.wbs_Proposed_Changes.update({
              where: { wbsProposedChangesId: foundCR.wbsProposedChangesId },
              data: { dateDeleted: new Date() }
            });
          }
        }

        return tx.change_Request.findUniqueOrThrow({ where: { crId }, select: { notificationSlackThreads: true } });
      },
      // validating a project's proposed changes checks every work package in it, which can take a while
      { timeout: 20000 }
    );

    // notifications only after the transaction commits, since slack messages can't be rolled back.
    // the CR is already reopened by now, so a failed notification is logged instead of failing the resubmit
    // with no requested reviewers, the reviewer who declined it is the one who needs to look again
    let reviewers = foundCR.requestedReviewers;
    if (reviewers.length === 0) reviewers = [currentReview.reviewer];

    try {
      await sendSlackCRResubmittedToThread(notificationSlackThreads, crId, foundCR.identifier, reviewers);
    } catch (error) {
      console.error(`Failed to send the resubmit Slack notification for change request ${crId}:`, error);
    }

    try {
      if (reviewers.length > 0) await sendCrRequestReviewPopUp(foundCR, reviewers, organization.organizationId);
    } catch (error) {
      console.error(`Failed to send the resubmit pop-up for change request ${crId}:`, error);
    }
  }

  /**
   * Deletes the Change Request
   * @param submitter The user who deleted the change request
   * @param crId the change request to be deleted
   * @param organization the organization the user is currently in
   */
  static async deleteChangeRequest(submitter: User, crId: string, organization: Organization): Promise<void> {
    const foundCR = await prisma.change_Request.findUnique({
      where: { crId },
      include: { wbsElement: true }
    });

    if (!foundCR) throw new NotFoundException('Change Request', crId);
    if (foundCR.dateDeleted) throw new DeletedException('Change Request', crId);
    if (foundCR.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Change Request');

    if (
      !(
        (await userHasPermission(submitter.userId, organization.organizationId, isAdmin)) ||
        submitter.userId === foundCR.submitterId
      )
    )
      throw new AccessDeniedAdminOnlyException('delete change requests');

    if (foundCR.currentReviewId) throw new HttpException(400, `Cannot delete a reviewed change request!`);

    await prisma.change_Request.update({
      where: { crId },
      data: { dateDeleted: new Date(), deletedBy: { connect: { userId: submitter.userId } } }
    });
  }

  /**
   * Sets reviewers to the given change request and pings them on slack
   * @param submitter The user requesting the review
   * @param userIds The requested reviewers on the change request
   * @param crId The change request that will be reviewed
   * @param organization The organization the user is currently in
   */
  static async requestCRReview(submitter: User, userIds: string[], crId: string, organization: Organization): Promise<void> {
    const reviewers = await getUsersWithSettings(userIds);

    const underLeadsPromises = reviewers.map(async (user) => {
      return { ...user, underLead: !(await userHasPermission(user.userId, organization.organizationId, isLeadership)) };
    });

    const underLeads = (await Promise.all(underLeadsPromises)).filter((reviewer) => reviewer.underLead);

    if (underLeads.length > 0) {
      const underLeadsNames = underLeads.map((reviewer) => reviewer.firstName + ' ' + reviewer.lastName);
      throw new AccessDeniedException(`The following user(s) are not leadership: ${underLeadsNames.join(', ')}`);
    }

    const missingReviewersSettings = reviewers.filter((reviewer) => reviewer.userSettings == null);

    if (missingReviewersSettings.length > 0) {
      const missingReviewerSettingsNames = missingReviewersSettings.map(
        (reviewer) => reviewer.firstName + ' ' + reviewer.lastName
      );
      throw new AccessDeniedException(`The following user(s) have no slackId: ${missingReviewerSettingsNames.join(', ')}`);
    }

    const foundCR = await prisma.change_Request.findUnique({
      where: { crId },
      ...getChangeRequestWithProjectAndWorkPackageQueryArgs(organization.organizationId)
    });

    if (!foundCR) throw new NotFoundException('Change Request', crId);
    if (foundCR.dateDeleted) throw new DeletedException('Change Request', crId);
    if (foundCR.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Change Request');
    if (foundCR.submitterId !== submitter.userId)
      throw new AccessDeniedException(`Only the author of this change request can request a reviewer`);
    if (foundCR.currentReview) throw new HttpException(400, `Cannot request a review on an already reviewed change request`);

    const oldRequestedReviewersIds = foundCR.requestedReviewers.map((reviewer) => reviewer.userId);

    const reviewerIds = reviewers.map((reviewer) => ({ userId: reviewer.userId }));
    const newReviewers = reviewers.filter((user) => !oldRequestedReviewersIds.includes(user.userId));

    await prisma.change_Request.update({
      where: { crId },
      data: { requestedReviewers: { set: reviewerIds } }
    });

    await sendSlackRequestedReviewNotification(newReviewers, changeRequestTransformer(foundCR));
    await sendCrRequestReviewPopUp(foundCR, newReviewers, organization.organizationId);
  }
}
