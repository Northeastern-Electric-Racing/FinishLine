import prisma, { PrismaTransactionClient } from '../prisma/prisma.js';
import { wbsNumOf } from './utils.js';
import {
  Prisma,
  Change_Request,
  Change_Request_Review,
  Change,
  Link_Type,
  Description_Bullet_Type,
  Project,
  Work_Package,
  WBS_Element,
  Organization,
  CR_Type
} from '@prisma/client';
import {
  DescriptionBulletPreview,
  formatDateOnly,
  isSameDayUTC,
  LinkCreateArgs,
  ProjectProposedChangesCreateArgs,
  WbsNumber,
  wbsPipe,
  WorkPackageProposedChangesCreateArgs,
  WorkPackageStage,
  User
} from 'shared';
import { DeletedException, HttpException, NotFoundException } from './errors.utils.js';
import { ChangeRequestStatus } from 'shared';
import {
  ChangeRequestQueryArgs,
  ProjectProposedChangesQueryArgs,
  WbsProposedChangeQueryArgs,
  WorkPackageProposedChangesQueryArgs
} from '../prisma-query-args/change-requests.query-args.js';
import ProjectsService from '../services/projects.services.js';
import WorkPackagesService from '../services/work-packages.services.js';
import { descriptionBulletToDescriptionBulletPreview } from './description-bullets.utils.js';
import { sendSlackCRReviewedNotification } from './slack.utils.js';
import { validateBlockedBys } from './work-packages.utils.js';

/** The notes on the denial each open change request gets when its work package is deleted */
export const WORK_PACKAGE_DELETED_DENIAL_NOTES = 'Denied: the work package was deleted';

/**
 * Saves a review of a change request and makes it the change request's current review, the one that decides its
 * status. Every review goes through here, so each one is kept in the change request's review history
 * @param review the review to save
 * @param review.crId the change request being reviewed
 * @param review.reviewerId the user reviewing it
 * @param review.accepted whether the change request was accepted
 * @param review.reviewNotes the reviewer's notes, if any
 * @param review.wbsProposedChangesId the proposed changes this review is on, if the change request has any
 * @param review.dateReviewed when it was reviewed (defaults to now)
 * @param tx the transaction client to save it in, so it rolls back with the rest of the review (defaults to prisma)
 * @returns the saved review
 */
export const createCurrentChangeRequestReview = async (
  review: {
    crId: string;
    reviewerId: string;
    accepted: boolean;
    reviewNotes?: string | null;
    wbsProposedChangesId?: string | null;
    dateReviewed?: Date;
  },
  tx: PrismaTransactionClient = prisma
) => {
  const { crId, reviewerId, accepted, reviewNotes, wbsProposedChangesId, dateReviewed } = review;

  const createdReview = await tx.change_Request_Review.create({
    data: {
      changeRequest: { connect: { crId } },
      reviewer: { connect: { userId: reviewerId } },
      accepted,
      reviewNotes: reviewNotes ?? null,
      dateReviewed: dateReviewed ?? new Date(),
      ...(wbsProposedChangesId ? { wbsProposedChanges: { connect: { wbsProposedChangesId } } } : {})
    }
  });

  await tx.change_Request.update({
    where: { crId },
    data: { currentReview: { connect: { changeRequestReviewId: createdReview.changeRequestReviewId } } }
  });

  return createdReview;
};

/** Makes sure that a change request has been accepted already (and not deleted)
 * @param crId - the id of the change request to check
 * @param tx the transaction client to read with, so it sees the review inside the same transaction (defaults to prisma)
 * @returns the change request
 * @throws if the change request is unreviewed, denied, or deleted
 */
export const validateChangeRequestAccepted = async (crId: string, tx: PrismaTransactionClient = prisma) => {
  const changeRequest = await tx.change_Request.findUnique({
    where: { crId },
    include: { changes: true, currentReview: true }
  });

  if (!changeRequest) throw new NotFoundException('Change Request', crId);
  if (changeRequest.dateDeleted) throw new HttpException(400, 'Cannot use a deleted change request!');
  if (!changeRequest.currentReview) throw new HttpException(400, 'Cannot implement an unreviewed change request');
  if (!changeRequest.currentReview.accepted) throw new HttpException(400, 'Cannot implement a denied change request');

  return changeRequest;
};

/** The fields a change request's status is worked out from */
export type ChangeRequestStatusFields = {
  changes: Change[];
  currentReview: Pick<Change_Request_Review, 'accepted'> | null;
};

/**
 * Calculates the status of a change request.
 * @param changeRequest the change request, with its changes and current review
 * @returns The status of the change request. Can either be Open, Accepted, Denied, or Implemented
 */
export const calculateChangeRequestStatus = (changeRequest: ChangeRequestStatusFields): ChangeRequestStatus => {
  if (changeRequest.changes.length) return ChangeRequestStatus.Implemented;
  // no current review means it's waiting for review, including after being resubmitted
  if (!changeRequest.currentReview) return ChangeRequestStatus.Open;
  return changeRequest.currentReview.accepted ? ChangeRequestStatus.Accepted : ChangeRequestStatus.Denied;
};

export const getDateImplemented = (changeRequest: Change_Request & { changes: Change[] }): Date | undefined => {
  return changeRequest.changes.reduce(
    (res: Date | undefined, change) =>
      !res || change.dateImplemented.valueOf() < res.valueOf() ? change.dateImplemented : res,
    undefined
  );
};

/**
 * Determines whether all the change requests in an array of change requests have been reviewed or implemented
 * @param changeRequests the given array of change requests
 * @returns true if all the change requests have been reviewed, and false otherwise
 */
export const allChangeRequestsReviewed = (changeRequests: (Change_Request & { changes: Change[] })[]) => {
  return changeRequests.every((changeRequest) => changeRequest.currentReviewId || getDateImplemented(changeRequest));
};

export interface ProposedChangedValidationResult<T> {
  originalElement: T;
  links: (LinkCreateArgs & { linkType: Link_Type })[];
  descriptionBullets: (DescriptionBulletPreview & { descriptionBulletType: Description_Bullet_Type })[];
  validatedBlockedBys: WBS_Element[];
  carId?: string;
  workPackageProposedChanges: ProposedChangedValidationResult<WorkPackageProposedChangesCreateArgs>[];
}

/**
 * Determines if the project lead, project manager, and links all exist
 * @param name the name of the wbs element
 * @param links the links to be verified
 * @param descriptionBullets the description bullets to be verified
 * @param workPackageProposedChanges the work package proposed changes to be verified
 * @param organizationId the organization id the current user is in
 * @param carNumber the car number of the change request's WBS element
 * @param leadId the lead id to be verified
 * @param managerId the manager id to be verified
 */
export const validateProposedChangesFields = async <T>(
  originalElement: T,
  links: LinkCreateArgs[],
  descriptionBullets: DescriptionBulletPreview[],
  blockedBy: WbsNumber[],
  workPackageProposedChanges: WorkPackageProposedChangesCreateArgs[],
  organizationId: string,
  carNumber?: number,
  leadId?: string,
  managerId?: string
): Promise<ProposedChangedValidationResult<T>> => {
  if (leadId) {
    const lead = await prisma.user.findUnique({ where: { userId: leadId }, include: { organizations: true } });
    if (!lead) throw new NotFoundException('User', leadId);
    if (!lead.organizations.map((org) => org.organizationId).includes(organizationId))
      throw new HttpException(400, 'Project lead does not belong to the organization');
  }

  if (managerId) {
    const manager = await prisma.user.findUnique({
      where: { userId: managerId },
      include: { organizations: true }
    });
    if (!manager) throw new NotFoundException('User', managerId);
    if (!manager.organizations.map((org) => org.organizationId).includes(organizationId))
      throw new HttpException(400, 'Project manager does not belong to the organization');
  }

  const linksWithLinkTypes = links.map(async (link) => {
    const linkType = await prisma.link_Type.findUnique({
      where: { uniqueLinkType: { name: link.linkTypeName, organizationId } }
    });
    if (!linkType) throw new NotFoundException('Link Type', link.linkTypeName);
    return {
      ...link,
      linkType
    };
  });

  const descriptionBulletsWithTypes = descriptionBullets.map(async (bullet) => {
    const descriptionBulletType = await prisma.description_Bullet_Type.findUnique({
      where: { uniqueDescriptionBulletType: { name: bullet.type, organizationId } }
    });
    if (!descriptionBulletType) throw new NotFoundException('Description Bullet Type', bullet.type);
    return {
      ...bullet,
      descriptionBulletType
    };
  });

  let foundCarId = undefined;
  // Car number could be zero and a truthy check would fail
  if (carNumber !== undefined) {
    const carWbs = await prisma.wBS_Element.findUnique({
      where: {
        wbsNumber: {
          carNumber,
          projectNumber: 0,
          workPackageNumber: 0,
          organizationId
        }
      },
      include: {
        car: true
      }
    });
    if (!carWbs?.car) throw new NotFoundException('Car', carNumber);
    foundCarId = carWbs.car.carId;
  }

  const promises = workPackageProposedChanges.map(async (proposedChange) => {
    return await validateProposedChangesFields(
      proposedChange,
      [],
      proposedChange.descriptionBullets,
      proposedChange.blockedBy,
      [],
      organizationId,
      carNumber,
      proposedChange.leadId,
      proposedChange.managerId
    );
  });

  const resolvedChanges = await Promise.all(promises);

  // blockers have to be on the same car, so the car is needed to check them
  if (blockedBy.length > 0 && carNumber === undefined)
    throw new HttpException(400, 'A car number is required to validate blockers');
  const validatedBlockedBys = carNumber === undefined ? [] : await validateBlockedBys(blockedBy, organizationId, carNumber);

  return {
    originalElement,
    links: await Promise.all(linksWithLinkTypes),
    descriptionBullets: await Promise.all(descriptionBulletsWithTypes),
    validatedBlockedBys,
    carId: foundCarId,
    workPackageProposedChanges: resolvedChanges
  };
};

/**
 * throws an error if there are any other open unreviewed or unimplemented change requests for this wbs element
 *
 * @param wbsElemId the wbs element id to find CRs with
 * @param excludeCrId a change request being reopened, which isn't counted, so no other open one is allowed
 * @throws if the WBS element has open unreviewed change requests
 */
export const validateNoUnreviewedOpenCRs = async (wbsElemId: string, excludeCrId?: string) => {
  const openCRs = await prisma.change_Request.findMany({
    where: {
      wbsElementId: wbsElemId,
      currentReviewId: null,
      dateDeleted: null,
      changes: { none: {} },
      ...(excludeCrId && { crId: { not: excludeCrId } })
    }
  });
  if (openCRs.length > (excludeCrId ? 0 : 1))
    throw new HttpException(400, 'There are other open unreviewed change requests for this WBS element');
};

/**
 * throws an error if there are any other open unreviewed change requests for this other reason
 * @param otherReasonId the other reason Id to find CRs with
 * @throws if the Category has open unreviewed change requests
 *
 */
export const validateNoUnreviewedOpenOtherReasonCRs = async (otherReasonId: string) => {
  const openCRs = await prisma.change_Request.findMany({
    where: { categoryId: otherReasonId, currentReviewId: null, dateDeleted: null }
  });
  if (openCRs.length > 1)
    throw new HttpException(400, 'There are other open unreviewed change requests for this WBS element');
};

/**
 * throws an error if there are any other open unreviewed change requests for this account code
 * @param accountCodeId the account code id to find CRs with
 * @throws if the Account Code has open unreviewed change requests
 *
 */
export const validateNoUnreviewedOpenAccountCodeCRs = async (accountCodeId: string) => {
  const openCRs = await prisma.change_Request.findMany({
    where: { accountCodeId, currentReviewId: null, dateDeleted: null }
  });
  if (openCRs.length > 1)
    throw new HttpException(400, 'There are other open unreviewed change requests for this WBS element');
};

/**
 * Applies the proposed changes by either creating a project if the newProject field is true or editing a project if the newProject field is false and there is an associated project
 * @param wbsProposedChanges the wbs proposed changes of the change request
 * @param projectProposedChanges  the project proposed changes of the change request
 * @param associatedProject the optional associated project of the change request
 * @param reviewer  the user reviewing the change request
 * @param crId  the change request id
 * @param carNumber the car number of the change request's WBS element
 * @param tx the review's transaction, so the project and its work packages are saved with the review
 */
export const applyProjectProposedChanges = async (
  wbsProposedChanges: Prisma.Wbs_Proposed_ChangesGetPayload<WbsProposedChangeQueryArgs>,
  projectProposedChanges: Prisma.Project_Proposed_ChangesGetPayload<ProjectProposedChangesQueryArgs>,
  associatedProject: Project | null,
  reviewer: User,
  crId: string,
  carNumber: number,
  organization: Organization,
  tx: PrismaTransactionClient
) => {
  if (projectProposedChanges) {
    const links = wbsProposedChanges.links.map((link) => {
      return {
        ...link,
        linkTypeName: link.linkType.name
      };
    });
    const descriptionBullets = wbsProposedChanges.proposedDescriptionBulletChanges.map(
      descriptionBulletToDescriptionBulletPreview
    );

    let projectWbsNum: WbsNumber | null = null;
    if (!associatedProject) {
      const proj = await ProjectsService.createProject(
        reviewer,
        crId,
        carNumber,
        wbsProposedChanges.name,
        projectProposedChanges.summary,
        projectProposedChanges.teams.map((team) => team.teamId),
        projectProposedChanges.budget,
        links,
        descriptionBullets,
        wbsProposedChanges.leadId,
        wbsProposedChanges.managerId,
        organization,
        tx
      );

      projectWbsNum = proj.wbsNum;
    } else if (associatedProject) {
      // Map proposed links back to the current project's real linkIds so that
      // editProject's linkId-based comparator correctly detects unchanged links.
      const currentProject = await tx.project.findUnique({
        where: { projectId: associatedProject.projectId },
        include: { wbsElement: { include: { links: { where: { dateDeleted: null }, include: { linkType: true } } } } }
      });
      const existingLinkIdByType = new Map(currentProject?.wbsElement.links.map((l) => [l.linkType.name, l.linkId]) ?? []);
      const linksWithRealIds = links.map((link) => ({
        ...link,
        linkId: existingLinkIdByType.get(link.linkTypeName) ?? '-1'
      }));

      await ProjectsService.editProject(
        reviewer,
        associatedProject.projectId,
        crId,
        wbsProposedChanges.name,
        projectProposedChanges.budget,
        projectProposedChanges.summary,
        descriptionBullets,
        linksWithRealIds,
        wbsProposedChanges.leadId,
        wbsProposedChanges.managerId,
        organization,
        tx
      );

      // editProject throws when the project doesn't exist, so it's here
      projectWbsNum = currentProject ? wbsNumOf(currentProject.wbsElement) : null;
    }

    for (const proposedChange of projectProposedChanges.workPackageProposedChanges) {
      await applyWorkPackageProposedChanges(
        wbsProposedChanges,
        proposedChange,
        projectWbsNum,
        null,
        reviewer,
        crId,
        organization,
        tx
      );
    }
  }
};

/**
 * Applies the proposed changes by either creating a work package if the change request's WBS element is a project or editing a work package if the change request's WBS element is a work package
 * @param wbsProposedChanges the wbs proposed changes of the change request
 * @param workPackageProposedChanges the work package proposed changes of the change request
 * @param associatedProject the optional associated project of the change request
 * @param associatedWorkPackage  the optional associated work package of the change request
 * @param reviewer  the user reviewing the change request
 * @param crId  the change request id
 * @param organizationId the organization id of the user
 * @param tx the review's transaction, so the work package is saved with the review
 */
export const applyWorkPackageProposedChanges = async (
  wbsProposedChanges: Prisma.Wbs_Proposed_ChangesGetPayload<WbsProposedChangeQueryArgs>,
  workPackageProposedChanges: Prisma.Work_Package_Proposed_ChangesGetPayload<WorkPackageProposedChangesQueryArgs>,
  existingWbsNum: WbsNumber | null,
  associatedWorkPackage: Work_Package | null,
  reviewer: User,
  crId: string,
  organization: Organization,
  tx: PrismaTransactionClient
) => {
  if (existingWbsNum) {
    await WorkPackagesService.createWorkPackage(
      reviewer,
      workPackageProposedChanges.wbsProposedChanges.name,
      crId,
      workPackageProposedChanges.stage as WorkPackageStage,
      workPackageProposedChanges.startDate.toISOString().split('T')[0],
      workPackageProposedChanges.duration,
      workPackageProposedChanges.blockedBy,
      workPackageProposedChanges.wbsProposedChanges.proposedDescriptionBulletChanges.map(
        descriptionBulletToDescriptionBulletPreview
      ),
      existingWbsNum,
      organization,
      tx
    );
  } else if (associatedWorkPackage) {
    await WorkPackagesService.editWorkPackage(
      reviewer,
      associatedWorkPackage.workPackageId,
      wbsProposedChanges.name,
      crId,
      workPackageProposedChanges.stage as WorkPackageStage,
      workPackageProposedChanges.startDate.toISOString().split('T')[0],
      workPackageProposedChanges.duration,
      workPackageProposedChanges.blockedBy,
      wbsProposedChanges.proposedDescriptionBulletChanges.map(descriptionBulletToDescriptionBulletPreview),
      wbsProposedChanges.leadId,
      wbsProposedChanges.managerId,
      organization,
      tx
    );
  }
};

export const isWorkPackageProposedChanges = (
  cr: ProjectProposedChangesCreateArgs | WorkPackageProposedChangesCreateArgs
): cr is WorkPackageProposedChangesCreateArgs => 'startDate' in cr;

export const isProjectProposedChanges = (
  cr: ProjectProposedChangesCreateArgs | WorkPackageProposedChangesCreateArgs
): cr is ProjectProposedChangesCreateArgs => !('startDate' in cr);

/**
 * Builds a human-readable diff string comparing current WBS state to proposed changes.
 * Each changed field is shown as two lines: "− Field: old" and "+ Field: new".
 */
export const buildCRDiff = (
  currentWbs: {
    name: string;
    leadId: string | null;
    managerId: string | null;
    links: { url: string; linkType: { name: string } }[];
    project?: { budget: number; summary: string } | null;
    workPackage?: { startDate: Date; duration: number; stage: string | null } | null;
    descriptionBullets?: { detail: string; descriptionBulletType: { name: string } }[];
  },
  proposed: ProjectProposedChangesCreateArgs | WorkPackageProposedChangesCreateArgs | undefined
): string => {
  if (!proposed) return '';

  const isWpChange = isWorkPackageProposedChanges(proposed);
  const lines: string[] = [];

  const addDiff = (label: string, before: string | number | null | undefined, after: string | number | null | undefined) => {
    const b = before != null ? String(before) : null;
    const a = after != null ? String(after) : null;
    if ((b ?? '(none)') !== (a ?? '(none)')) {
      if (b != null) lines.push(`− ${label}: ${b}`);
      lines.push(`+ ${label}: ${a ?? '(none)'}`);
    }
  };

  const addLinkDiffs = (currentLinks: { url: string; linkType: { name: string } }[], proposedLinks: LinkCreateArgs[]) => {
    const currentMap = new Map(currentLinks.map((l) => [l.linkType.name, l.url]));
    const proposedMap = new Map(proposedLinks.map((l) => [l.linkTypeName, l.url]));
    for (const [name, url] of currentMap) {
      if (!proposedMap.has(name)) lines.push(`− ${name}: ${url}`);
    }
    for (const [name, url] of proposedMap) {
      if (!currentMap.has(name)) {
        lines.push(`+ ${name}: ${url}`);
      } else if (currentMap.get(name) !== url) {
        lines.push(`− ${name}: ${currentMap.get(name)}`);
        lines.push(`+ ${name}: ${url}`);
      }
    }
  };

  const addBulletDiffs = (
    currentBullets: { detail: string; descriptionBulletType: { name: string } }[],
    proposedBullets: DescriptionBulletPreview[]
  ) => {
    const allBulletTypeNames = new Set([
      ...currentBullets.map((b) => b.descriptionBulletType.name),
      ...proposedBullets.map((b) => b.type)
    ]);
    for (const bulletTypeName of allBulletTypeNames) {
      const currentDetails = new Set(
        currentBullets.filter((b) => b.descriptionBulletType.name === bulletTypeName).map((b) => b.detail)
      );
      const proposedDetails = new Set(proposedBullets.filter((b) => b.type === bulletTypeName).map((b) => b.detail));
      // add "- Type: detail" for each detail of this type that is in current but not proposed
      for (const detail of currentDetails) {
        if (!proposedDetails.has(detail)) lines.push(`− ${bulletTypeName}: ${detail}`);
      }
      // add "+ Type: detail" for each detail of this type that is in proposed but not current
      for (const detail of proposedDetails) {
        if (!currentDetails.has(detail)) lines.push(`+ ${bulletTypeName}: ${detail}`);
      }
    }
  };

  if (isWpChange) {
    if (!currentWbs.workPackage) {
      addDiff('Name', null, proposed.name);
      addDiff('Lead', null, proposed.leadId);
      addDiff('Manager', null, proposed.managerId);
      addDiff('Start date', null, proposed.startDate);
      addDiff('Duration', null, proposed.duration);
      addDiff('Stage', null, proposed.stage);
      proposed.links.forEach((l) => addDiff(l.linkTypeName, null, l.url));
      proposed.descriptionBullets.forEach((b) => addDiff(b.type, null, b.detail));
    } else {
      addDiff('Name', currentWbs.name, proposed.name);
      addDiff('Lead', currentWbs.leadId, proposed.leadId);
      addDiff('Manager', currentWbs.managerId, proposed.managerId);
      addDiff('Start date', formatDateOnly(currentWbs.workPackage.startDate, 'YYYY-MM-DD'), proposed.startDate);
      addDiff('Duration', currentWbs.workPackage.duration, proposed.duration);
      addDiff('Stage', currentWbs.workPackage.stage, proposed.stage);
      addLinkDiffs(currentWbs.links, proposed.links);
      addBulletDiffs(currentWbs.descriptionBullets ?? [], proposed.descriptionBullets);
      // the flag only counts when the timeline actually changes, checked the same way it is when it's saved
      const timelineChanged =
        !isSameDayUTC(new Date(proposed.startDate), currentWbs.workPackage.startDate) ||
        currentWbs.workPackage.duration !== proposed.duration;
      if (timelineChanged && proposed.timelineChangeFromUnmarkedBlocker) {
        lines.push('+ Timeline change from unmarked blocker: Yes');
      }
    }
  } else if (!currentWbs.project) {
    addDiff('Name', null, proposed.name);
    addDiff('Lead', null, proposed.leadId);
    addDiff('Manager', null, proposed.managerId);
    addDiff('Budget', null, proposed.budget);
    addDiff('Summary', null, proposed.summary);
    proposed.links.forEach((l) => addDiff(l.linkTypeName, null, l.url));
    proposed.descriptionBullets.forEach((b) => addDiff(b.type, null, b.detail));
  } else {
    addDiff('Name', currentWbs.name, proposed.name);
    addDiff('Lead', currentWbs.leadId, proposed.leadId);
    addDiff('Manager', currentWbs.managerId, proposed.managerId);
    addDiff('Budget', currentWbs.project.budget, proposed.budget);
    addDiff('Summary', currentWbs.project.summary, proposed.summary);
    addLinkDiffs(currentWbs.links, proposed.links);
    addBulletDiffs(currentWbs.descriptionBullets ?? [], proposed.descriptionBullets);
  }

  return lines.join('\n');
};

/**
 * Sends a slack notification to the submitter of the change request that their change request has been reviewed
 * @param foundCR the change request that was reviewed
 * @param reviewNotes the notes from the review that was just saved
 */
export const sendCRSubmitterReviewedNotification = async (
  foundCR: Prisma.Change_RequestGetPayload<ChangeRequestQueryArgs>,
  reviewNotes?: string | null
) => {
  const creatorUserSettings = await prisma.user_Settings.findUnique({ where: { userId: foundCR.submitterId } });
  if (creatorUserSettings && creatorUserSettings.slackId) {
    await sendSlackCRReviewedNotification(
      creatorUserSettings.slackId,
      foundCR.crId,
      foundCR.identifier,
      reviewNotes ?? null
    );
  }
};

export const validateWbsElement = async (wbsNum: WbsNumber, organization: Organization): Promise<WBS_Element> => {
  const wbsElement = await prisma.wBS_Element.findUnique({
    where: {
      wbsNumber: {
        ...wbsNum,
        organizationId: organization.organizationId
      }
    }
  });

  if (!wbsElement) throw new NotFoundException('WBS Element', wbsPipe(wbsNum));
  if (wbsElement.dateDeleted) throw new DeletedException('WBS Element', wbsPipe(wbsNum));
  return wbsElement;
};

/**
 * Stands in for a direct edit's change request id while its changes are worked out, before the minor-edit CR
 * exists. It is always replaced with the real id before anything is saved
 */
export const PENDING_CHANGE_REQUEST_ID = 'pending';

/**
 * Creates an auto-approved change request for an edit that doesn't need review,
 * so the edit's changes can still be recorded in change history
 * @param submitter the user making the edit, also recorded as the reviewer
 * @param wbsElementId the wbs element being edited
 * @param organizationId the organization the user is currently in
 * @param tx the transaction client to create it in, so it rolls back with the edit (defaults to prisma)
 * @returns the id of the created change request
 */
export const createNonMeaningfulChangeRequest = async (
  submitter: User,
  wbsElementId: string,
  organizationId: string,
  tx: PrismaTransactionClient = prisma
): Promise<string> => {
  const numChangeRequests = await tx.change_Request.count({ where: { organizationId } });

  const changeRequest = await tx.change_Request.create({
    data: {
      submitter: { connect: { userId: submitter.userId } },
      wbsElement: { connect: { wbsElementId } },
      type: CR_Type.NON_MEANINGFUL,
      organization: { connect: { organizationId } },
      identifier: numChangeRequests + 1
    }
  });

  // the submitter approves their own minor edit, and that approval is kept as its review
  await createCurrentChangeRequestReview(
    {
      crId: changeRequest.crId,
      reviewerId: submitter.userId,
      accepted: true,
      reviewNotes: 'Auto-approved: this change does not need review'
    },
    tx
  );

  return changeRequest.crId;
};
