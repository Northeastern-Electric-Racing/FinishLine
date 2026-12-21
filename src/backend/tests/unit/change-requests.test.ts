import { CR_Type, Organization, Role_Type, Theme, User, WBS_Element_Status } from '@prisma/client';
import {
  createTestCar,
  createTestOrganization,
  createTestProject,
  createTestUser,
  createTestWorkPackage,
  resetUsers
} from '../test-utils.js';
import ChangeRequestsService from '../../src/services/change-requests.services.js';
import {
  supermanAdmin,
  aquamanLeadership,
  greenlanternHead,
  flashAdmin,
  robinMember,
  batmanAppAdmin
} from '../test-data/users.test-data.js';
import prisma from '../../src/prisma/prisma.js';
import {
  AccessDeniedException,
  AccessDeniedGuestException,
  AccessDeniedMemberException,
  HttpException
} from '../../src/utils/errors.utils.js';
import { buildCRDiff, createCurrentChangeRequestReview } from '../../src/utils/change-requests.utils.js';
import WorkPackagesService from '../../src/services/work-packages.services.js';
import {
  calculateEndDate,
  ChangeRequestStatus,
  formatDateOnly,
  ProjectProposedChangesCreateArgs,
  WorkPackageProposedChangesCreateArgs
} from 'shared';
import { vi } from 'vitest';
import * as slackModule from '../../src/integrations/slack.js';
import * as slackUtils from '../../src/utils/slack.utils.js';
import { sendCascadeTimelineChangeNotification, WorkPackageTimelineChange } from '../../src/utils/slack.utils.js';
import * as popUpUtils from '../../src/utils/pop-up.utils.js';

describe('Change Request Tests', () => {
  let orgId: string;
  let organization: Organization;
  let user: User;
  let wpWbsElementId: string;
  let workPackageId: string;
  let startDate: Date;

  beforeEach(async () => {
    organization = await createTestOrganization();
    orgId = organization.organizationId;
    user = await createTestUser(supermanAdmin, orgId);
    await prisma.wBS_Element.create({
      data: {
        carNumber: 12,
        projectNumber: 13,
        workPackageNumber: 14,
        name: 'test wbs',
        organizationId: orgId,
        status: WBS_Element_Status.INACTIVE
      }
    });
    const car = await createTestCar(orgId, user.userId, 2);
    const project = await createTestProject(user, orgId, undefined, car.carId, 2, 1);
    const wp = await createTestWorkPackage(user, orgId, project.projectId, 2, 1, 1);

    wpWbsElementId = wp.wbsElement.wbsElementId;
    ({ workPackageId, startDate } = wp);
  });

  // the work package's current values, in the shape editWorkPackage and proposed changes take
  const currentWorkPackage = async () => {
    const wp = await prisma.work_Package.findUniqueOrThrow({
      where: { workPackageId },
      include: {
        wbsElement: {
          include: { descriptionBullets: { where: { dateDeleted: null }, include: { descriptionBulletType: true } } }
        }
      }
    });
    return {
      name: wp.wbsElement.name,
      startDate: wp.startDate.toISOString().split('T')[0],
      duration: wp.duration,
      leadId: wp.wbsElement.leadId,
      managerId: wp.wbsElement.managerId,
      descriptionBullets: wp.wbsElement.descriptionBullets.map((bullet) => ({
        id: bullet.descriptionId,
        detail: bullet.detail,
        type: bullet.descriptionBulletType.name
      }))
    };
  };

  afterEach(async () => {
    await resetUsers();
  });

  describe('Create Change Request', () => {
    it('create change request on an inactive project - project changes', async () => {
      const cr = await ChangeRequestsService.createStandardChangeRequest(user, 12, 13, 14, 'Explaining', organization);

      expect(cr.submitter.userId).toEqual(user.userId);
      expect(cr.wbsNum?.carNumber).toEqual(12);
      expect(cr.wbsNum?.projectNumber).toEqual(13);
      expect(cr.wbsNum?.workPackageNumber).toEqual(14);

      expect(cr.why).toEqual('Explaining');

      expect(cr.wbsNum).toBeDefined();
      expect(cr.wbsNum).not.toBeNull();

      const wbsElement = await prisma.wBS_Element.findUnique({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        }
      });

      expect(wbsElement?.status).toEqual(WBS_Element_Status.INACTIVE);
      expect(wbsElement?.carNumber).toEqual(12);
      expect(wbsElement?.projectNumber).toEqual(13);
      expect(wbsElement?.workPackageNumber).toEqual(14);
    });
    it('create change request does not make active project inactive - project changes', async () => {
      await prisma.wBS_Element.update({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        },
        data: {
          status: WBS_Element_Status.ACTIVE
        }
      });

      await ChangeRequestsService.createStandardChangeRequest(user, 12, 13, 14, 'Explaining', organization);

      const wbsElement = await prisma.wBS_Element.findUnique({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        }
      });

      expect(wbsElement?.status).toEqual(WBS_Element_Status.ACTIVE);
      expect(wbsElement?.carNumber).toEqual(12);
      expect(wbsElement?.projectNumber).toEqual(13);
      expect(wbsElement?.workPackageNumber).toEqual(14);
    });
    it('create change request does not make active project inactive - work package changes', async () => {
      await prisma.wBS_Element.update({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        },
        data: {
          status: WBS_Element_Status.ACTIVE
        }
      });

      const cr = await ChangeRequestsService.createStandardChangeRequest(user, 12, 13, 14, 'Explaining', organization);

      const wbsElement = await prisma.wBS_Element.findUnique({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        }
      });
      expect(cr.submitter.userId).toEqual(user.userId);
      expect(cr.wbsNum?.carNumber).toEqual(12);
      expect(cr.wbsNum?.projectNumber).toEqual(13);
      expect(cr.wbsNum?.workPackageNumber).toEqual(14);

      expect(cr.why).toEqual('Explaining');

      expect(cr.wbsNum).toBeDefined();
      expect(cr.wbsNum).not.toBeNull();

      expect(wbsElement?.status).toEqual(WBS_Element_Status.ACTIVE);
      expect(wbsElement?.carNumber).toEqual(12);
      expect(wbsElement?.projectNumber).toEqual(13);
      expect(wbsElement?.workPackageNumber).toEqual(14);
    });
    it('create change request on an inactive project - work package changes', async () => {
      await prisma.wBS_Element.update({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        },
        data: {
          status: WBS_Element_Status.INACTIVE
        }
      });

      await ChangeRequestsService.createStandardChangeRequest(user, 12, 13, 14, 'Explaining', organization);

      const wbsElement = await prisma.wBS_Element.findUnique({
        where: {
          wbsNumber: {
            carNumber: 12,
            projectNumber: 13,
            workPackageNumber: 14,
            organizationId: organization.organizationId
          }
        }
      });

      expect(wbsElement?.status).toEqual(WBS_Element_Status.INACTIVE);
      expect(wbsElement?.carNumber).toEqual(12);
      expect(wbsElement?.projectNumber).toEqual(13);
      expect(wbsElement?.workPackageNumber).toEqual(14);
    });
  });

  describe('Activation Change Requests', () => {
    it('does not log a manager change when the manager stays the same', async () => {
      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      const newLead = await createTestUser(aquamanLeadership, orgId);

      const crId = await ChangeRequestsService.createActivationChangeRequest(
        user,
        2,
        1,
        1,
        newLead.userId,
        wbs!.managerId!,
        startDate,
        true,
        organization
      );

      const changes = await prisma.change.findMany({ where: { changeRequestId: crId } });
      expect(changes.find((c) => c.detail.includes('Project Lead'))).toBeDefined();
      expect(changes.find((c) => c.detail.includes('Project Manager'))).toBeUndefined();
    });
  });

  describe('Review Change Request with Requested Reviewers', () => {
    let submitterUser: User;
    let leadershipUser1: User;
    let leadershipUser2: User;
    let nonRequestedLeadership: User;
    let memberUser: User;
    let changeRequestId: string;

    beforeEach(async () => {
      // Use the existing user from the main beforeEach
      submitterUser = user;

      // Create users with User_Settings that include slackId (needed for requestCRReview)
      leadershipUser1 = await createTestUser(aquamanLeadership, orgId, {
        id: 'aquaman-settings',
        userId: '',
        defaultTheme: Theme.DARK,
        slackId: 'slack-aquaman'
      });

      leadershipUser2 = await createTestUser(greenlanternHead, orgId, {
        id: 'greenlantern-settings',
        userId: '',
        defaultTheme: Theme.DARK,
        slackId: 'slack-greenlantern'
      });

      nonRequestedLeadership = await createTestUser(flashAdmin, orgId, {
        id: 'flash-settings',
        userId: '',
        defaultTheme: Theme.DARK,
        slackId: 'slack-flash'
      });

      memberUser = await createTestUser(robinMember, orgId);

      // Create a simple change request with a proposed solution
      const cr = await ChangeRequestsService.createStandardChangeRequest(
        submitterUser,
        12,
        13,
        14,
        'Why it is being changed',
        organization
      );

      changeRequestId = cr.crId;
    });

    it('allows any leadership to review when no reviewers are requested', async () => {
      const reviewResult = await ChangeRequestsService.reviewChangeRequest(
        nonRequestedLeadership,
        changeRequestId,
        false,
        organization,
        'Looks good'
      );

      expect(reviewResult).toBe(changeRequestId);

      const updatedCR = await prisma.change_Request.findUnique({
        where: { crId: changeRequestId },
        include: { currentReview: true }
      });

      expect(updatedCR?.currentReview?.reviewerId).toBe(nonRequestedLeadership.userId);
      expect(updatedCR?.currentReview?.accepted).toBe(false);
    });

    it('allows requested reviewer to review when reviewers are requested', async () => {
      await ChangeRequestsService.requestCRReview(
        submitterUser,
        [leadershipUser1.userId, leadershipUser2.userId],
        changeRequestId,
        organization
      );

      const reviewResult = await ChangeRequestsService.reviewChangeRequest(
        leadershipUser1,
        changeRequestId,
        false,
        organization,
        'Approved'
      );

      expect(reviewResult).toBe(changeRequestId);

      const updatedCR = await prisma.change_Request.findUnique({
        where: { crId: changeRequestId },
        include: { currentReview: true }
      });

      expect(updatedCR?.currentReview?.reviewerId).toBe(leadershipUser1.userId);
      expect(updatedCR?.currentReview?.accepted).toBe(false);
    });

    it('allows non-requested head/admin to review when reviewers are requested', async () => {
      await ChangeRequestsService.requestCRReview(
        submitterUser,
        [leadershipUser1.userId, leadershipUser2.userId],
        changeRequestId,
        organization
      );

      const reviewResult = await ChangeRequestsService.reviewChangeRequest(
        nonRequestedLeadership,
        changeRequestId,
        false,
        organization,
        'I want to review this'
      );

      expect(reviewResult).toBe(changeRequestId);
    });

    it('allows second requested reviewer to review when reviewers are requested', async () => {
      await ChangeRequestsService.requestCRReview(
        submitterUser,
        [leadershipUser1.userId, leadershipUser2.userId],
        changeRequestId,
        organization
      );

      const reviewResult = await ChangeRequestsService.reviewChangeRequest(
        leadershipUser2,
        changeRequestId,
        false,
        organization,
        'Approved by second reviewer'
      );

      expect(reviewResult).toBe(changeRequestId);

      const updatedCR = await prisma.change_Request.findUnique({
        where: { crId: changeRequestId },
        include: { currentReview: true }
      });

      expect(updatedCR?.currentReview?.reviewerId).toBe(leadershipUser2.userId);
      expect(updatedCR?.currentReview?.accepted).toBe(false);
    });

    it('rejects member user from being requested as a reviewer', async () => {
      // requestCRReview should fail when trying to add a non-leadership user
      await expect(
        ChangeRequestsService.requestCRReview(
          submitterUser,
          [leadershipUser1.userId, memberUser.userId],
          changeRequestId,
          organization
        )
      ).rejects.toThrow(AccessDeniedException);

      await expect(
        ChangeRequestsService.requestCRReview(
          submitterUser,
          [leadershipUser1.userId, memberUser.userId],
          changeRequestId,
          organization
        )
      ).rejects.toThrow('The following user(s) are not leadership: Dick Grayson');
    });

    it('allows non-requested head/admin to reject when reviewers are requested', async () => {
      await ChangeRequestsService.requestCRReview(submitterUser, [leadershipUser1.userId], changeRequestId, organization);

      const reviewResult = await ChangeRequestsService.reviewChangeRequest(
        nonRequestedLeadership,
        changeRequestId,
        false,
        organization,
        'Rejecting this'
      );

      expect(reviewResult).toBe(changeRequestId);
    });
    it('rejects member user from reviewing even when no specific reviewer is requested', async () => {
      await expect(
        ChangeRequestsService.reviewChangeRequest(memberUser, changeRequestId, false, organization, 'trying to review')
      ).rejects.toThrow(AccessDeniedMemberException);
    });
  });

  describe('Resubmit Change Request', () => {
    let reviewerUser: User;
    let requestedReviewer: User;
    let crId: string;

    const wpChanges = (name: string): WorkPackageProposedChangesCreateArgs => ({
      name,
      duration: 3,
      startDate: '2026-01-05',
      blockedBy: [],
      descriptionBullets: [],
      links: []
    });

    const decline = (id: string) =>
      ChangeRequestsService.reviewChangeRequest(reviewerUser, id, false, organization, 'Needs work');

    beforeEach(async () => {
      // the CR below proposes work package changes on 12.13.14, which are validated against car 12
      await createTestCar(orgId, user.userId, 12);
      reviewerUser = await createTestUser(flashAdmin, orgId);
      requestedReviewer = await createTestUser(aquamanLeadership, orgId, {
        id: 'aquaman-settings',
        userId: '',
        defaultTheme: Theme.DARK,
        slackId: 'slack-aquaman'
      });

      const cr = await ChangeRequestsService.createStandardChangeRequest(
        user,
        12,
        13,
        14,
        'Original why',
        organization,
        requestedReviewer.userId,
        undefined,
        wpChanges('Original name')
      );
      ({ crId } = cr);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    it('reopens a declined CR with the edited proposed changes and keeps the decline in its history', async () => {
      await decline(crId);
      // submitted earlier, so the resubmit visibly moves it forward
      const declined = await prisma.change_Request.update({
        where: { crId },
        data: { dateSubmitted: new Date('2025-01-01') },
        include: { currentReview: true }
      });

      await ChangeRequestsService.resubmitChangeRequest(
        user,
        crId,
        'Edited why',
        organization,
        undefined,
        wpChanges('Edited name')
      );

      const resubmitted = await prisma.change_Request.findUniqueOrThrow({
        where: { crId },
        include: { wbsProposedChanges: true, requestedReviewers: true, reviews: true }
      });
      // reopened: no current review
      expect(resubmitted.currentReviewId).toBeNull();
      expect(resubmitted.why).toBe('Edited why');
      expect(resubmitted.identifier).toBe(declined.identifier);
      expect(resubmitted.dateSubmitted.getTime()).toBeGreaterThan(declined.dateSubmitted.getTime());
      expect(resubmitted.requestedReviewers.map((reviewer) => reviewer.userId)).toEqual([requestedReviewer.userId]);
      expect(resubmitted.wbsProposedChanges?.name).toBe('Edited name');
      expect(resubmitted.wbsProposedChangesId).not.toBe(declined.wbsProposedChangesId);

      // the decline is the same review row that was saved when it was declined
      expect(resubmitted.reviews).toHaveLength(1);
      expect(resubmitted.reviews[0]).toMatchObject({
        changeRequestReviewId: declined.currentReviewId,
        reviewerId: reviewerUser.userId,
        accepted: false,
        reviewNotes: 'Needs work',
        dateReviewed: declined.currentReview?.dateReviewed,
        // the review keeps the proposed changes that were declined
        wbsProposedChangesId: declined.wbsProposedChangesId
      });

      const oldProposedChanges = await prisma.wbs_Proposed_Changes.findUniqueOrThrow({
        where: { wbsProposedChangesId: declined.wbsProposedChangesId! }
      });
      expect(oldProposedChanges.dateDeleted).not.toBeNull();
    });

    it('returns the earlier decline, and which proposed changes were declined, with the change request', async () => {
      await decline(crId);
      const declined = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });

      await ChangeRequestsService.resubmitChangeRequest(
        user,
        crId,
        'Edited why',
        organization,
        undefined,
        wpChanges('Edited name')
      );

      const shown = await ChangeRequestsService.getChangeRequestByID(crId, organization);
      expect(shown.reviews?.map((review) => [review.reviewer.userId, review.accepted, review.reviewNotes])).toEqual([
        [reviewerUser.userId, false, 'Needs work']
      ]);
      expect(shown.reviews?.[0].wbsProposedChangesId).toBe(declined.wbsProposedChangesId);
      expect(shown.workPackageProposedChanges?.name).toBe('Edited name');
    });

    it('keeps the decline in the review history after the resubmitted CR is approved', async () => {
      await decline(crId);
      await ChangeRequestsService.resubmitChangeRequest(
        user,
        crId,
        'Edited why',
        organization,
        undefined,
        wpChanges('Edited name')
      );
      await ChangeRequestsService.reviewChangeRequest(reviewerUser, crId, true, organization, 'Looks good now');

      const shown = await ChangeRequestsService.getChangeRequestByID(crId, organization);
      // the approval is the current review, so it decides the status and the review fields
      expect(shown.status).toBe(ChangeRequestStatus.Accepted);
      expect(shown.accepted).toBe(true);
      expect(shown.reviewNotes).toBe('Looks good now');
      // every review, oldest first
      expect(shown.reviews?.map((review) => [review.accepted, review.reviewNotes])).toEqual([
        [false, 'Needs work'],
        [true, 'Looks good now']
      ]);
    }, 15000);

    it('still resubmits when the notifications fail', async () => {
      await decline(crId);
      vi.spyOn(slackUtils, 'sendSlackCRResubmittedToThread').mockRejectedValue(new Error('Slack is down'));
      vi.spyOn(popUpUtils, 'sendCrRequestReviewPopUp').mockRejectedValue(new Error('Pop-up failed'));
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await expect(
        ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization)
      ).resolves.toBeUndefined();

      const resubmitted = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });
      expect(resubmitted.currentReviewId).toBeNull();
      expect(resubmitted.why).toBe('Edited why');
    });

    it('removes the decline reaction before replying in each Slack thread', async () => {
      // the helper only sends in production
      vi.stubEnv('NODE_ENV', 'production');
      const removeSpy = vi.spyOn(slackModule, 'removeReactionFromMessage').mockResolvedValue(undefined);
      const replySpy = vi.spyOn(slackModule, 'replyToMessageInThread').mockResolvedValue(undefined);

      await slackUtils.sendSlackCRResubmittedToThread(
        [{ messageInfoId: 'message-info', channelId: 'TEAM_CHANNEL', timestamp: '123.456', changeRequestId: crId }],
        crId,
        7,
        []
      );

      expect(removeSpy).toHaveBeenCalledWith('TEAM_CHANNEL', '123.456', 'x');
      expect(replySpy).toHaveBeenCalledTimes(1);
      expect(removeSpy.mock.invocationCallOrder[0]).toBeLessThan(replySpy.mock.invocationCallOrder[0]);
    });

    it('keeps the existing proposed changes when none are sent', async () => {
      await decline(crId);
      const declined = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });

      await ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization);

      const resubmitted = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });
      expect(resubmitted.currentReviewId).toBeNull();
      expect(resubmitted.wbsProposedChangesId).toBe(declined.wbsProposedChangesId);
    });

    it('recomputes the snapshot from the work package as it is when resubmitted', async () => {
      const cr = await ChangeRequestsService.createStandardChangeRequest(
        user,
        2,
        1,
        1,
        'Original why',
        organization,
        undefined,
        undefined,
        wpChanges('Original name')
      );
      await decline(cr.crId);

      // the work package moved and gained a dependent since the first submission
      const movedStart = new Date('2025-03-03');
      const { projectId } = await prisma.work_Package.update({ where: { workPackageId }, data: { startDate: movedStart } });
      const dependent = await createTestWorkPackage(user, orgId, projectId, 2, 1, 2);
      await prisma.work_Package.update({
        where: { workPackageId: dependent.workPackageId },
        data: { blockedBy: { connect: { wbsElementId: wpWbsElementId } } }
      });

      await ChangeRequestsService.resubmitChangeRequest(user, cr.crId, 'Edited why', organization);

      const resubmitted = await prisma.change_Request.findUniqueOrThrow({ where: { crId: cr.crId } });
      expect(resubmitted.snapshotStartDate).toEqual(movedStart);
      expect(resubmitted.snapshotBlockingCount).toEqual(1);
    });

    it('decides the open-CR exemption from the current proposed changes when only why is edited', async () => {
      // proposing a new work package on project 2.1.0 is exempt from the one-open-CR rule
      const newWorkPackageCR = await ChangeRequestsService.createStandardChangeRequest(
        user,
        2,
        1,
        0,
        'Add a work package',
        organization,
        undefined,
        undefined,
        wpChanges('New work package')
      );
      await decline(newWorkPackageCR.crId);
      await ChangeRequestsService.createStandardChangeRequest(user, 2, 1, 0, 'Another open CR', organization);

      await ChangeRequestsService.resubmitChangeRequest(user, newWorkPackageCR.crId, 'Edited why', organization);

      const resubmitted = await prisma.change_Request.findUniqueOrThrow({ where: { crId: newWorkPackageCR.crId } });
      expect(resubmitted.currentReviewId).toBeNull();
    });

    it('lets only one of two simultaneous resubmits through', async () => {
      await decline(crId);

      const results = await Promise.allSettled([
        ChangeRequestsService.resubmitChangeRequest(user, crId, 'First', organization),
        ChangeRequestsService.resubmitChangeRequest(user, crId, 'Second', organization)
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.change_Request_Review.count({ where: { changeRequestId: crId } })).toEqual(1);
    });

    it('rejects project changes on a change request for a work package', async () => {
      await decline(crId);
      const projectChanges: ProjectProposedChangesCreateArgs = {
        name: 'Project',
        budget: 0,
        summary: 'summary',
        teamIds: [],
        workPackageProposedChanges: [],
        descriptionBullets: [],
        links: []
      };

      await expect(
        ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization, projectChanges)
      ).rejects.toThrow(new HttpException(400, 'A change request on a work package can only propose work package changes'));
    });

    it('rejects a different kind of proposed changes than the change request had', async () => {
      // proposing a new work package on project 2.1.0, then trying to resubmit it as project changes
      const newWorkPackageCR = await ChangeRequestsService.createStandardChangeRequest(
        user,
        2,
        1,
        0,
        'Add a work package',
        organization,
        undefined,
        undefined,
        wpChanges('New work package')
      );
      await decline(newWorkPackageCR.crId);
      const projectChanges: ProjectProposedChangesCreateArgs = {
        name: 'Project',
        budget: 0,
        summary: 'summary',
        teamIds: [],
        workPackageProposedChanges: [],
        descriptionBullets: [],
        links: []
      };

      await expect(
        ChangeRequestsService.resubmitChangeRequest(user, newWorkPackageCR.crId, 'Edited why', organization, projectChanges)
      ).rejects.toThrow(
        new HttpException(400, 'This change request proposes work package changes, so it can only be resubmitted with those')
      );
    });

    it('pings the reviewer who declined it when no reviewers were requested', async () => {
      // a CR on the work package with no requested reviewer
      const cr = await ChangeRequestsService.createStandardChangeRequest(
        user,
        2,
        1,
        1,
        'Original why',
        organization,
        undefined,
        undefined,
        wpChanges('Original name')
      );
      await decline(cr.crId);
      const slackSpy = vi.spyOn(slackUtils, 'sendSlackCRResubmittedToThread').mockResolvedValue();
      const popUpSpy = vi.spyOn(popUpUtils, 'sendCrRequestReviewPopUp').mockResolvedValue();

      await ChangeRequestsService.resubmitChangeRequest(user, cr.crId, 'Edited why', organization);

      const [[, , , slackReviewers]] = slackSpy.mock.calls;
      expect(slackReviewers.map((reviewer) => reviewer.userId)).toEqual([reviewerUser.userId]);
      const [[, popUpReviewers]] = popUpSpy.mock.calls;
      expect(popUpReviewers.map((reviewer) => reviewer.userId)).toEqual([reviewerUser.userId]);
    });

    it('rejects guests', async () => {
      await decline(crId);
      await prisma.role.updateMany({ where: { userId: user.userId }, data: { roleType: Role_Type.GUEST } });

      await expect(ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization)).rejects.toThrow(
        AccessDeniedGuestException
      );
    });

    it('only lets the creator resubmit', async () => {
      await decline(crId);

      await expect(
        ChangeRequestsService.resubmitChangeRequest(reviewerUser, crId, 'Edited why', organization)
      ).rejects.toThrow(AccessDeniedException);
    });

    it('rejects a CR that has not been reviewed', async () => {
      await expect(ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization)).rejects.toThrow(
        new HttpException(400, 'Only declined change requests can be resubmitted')
      );
    });

    it('rejects an accepted CR', async () => {
      await createCurrentChangeRequestReview({ crId, reviewerId: reviewerUser.userId, accepted: true });

      await expect(ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization)).rejects.toThrow(
        new HttpException(400, 'Only declined change requests can be resubmitted')
      );
    });

    it('rejects a declined CR that is not a standard CR', async () => {
      await prisma.change_Request.update({ where: { crId }, data: { type: CR_Type.ACTIVATION } });
      await createCurrentChangeRequestReview({ crId, reviewerId: reviewerUser.userId, accepted: false });

      await expect(ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization)).rejects.toThrow(
        new HttpException(400, 'Only standard change requests can be resubmitted')
      );
    });

    it('posts in the original Slack threads and re-pings the requested reviewers', async () => {
      await decline(crId);
      const declined = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });
      const slackSpy = vi.spyOn(slackUtils, 'sendSlackCRResubmittedToThread').mockResolvedValue();
      const popUpSpy = vi.spyOn(popUpUtils, 'sendCrRequestReviewPopUp').mockResolvedValue();

      await ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization);

      expect(slackSpy).toHaveBeenCalledTimes(1);
      const [[, slackCrId, identifier, slackReviewers]] = slackSpy.mock.calls;
      expect(slackCrId).toBe(crId);
      expect(identifier).toBe(declined.identifier);
      expect(slackReviewers.map((reviewer) => reviewer.userId)).toEqual([requestedReviewer.userId]);

      expect(popUpSpy).toHaveBeenCalledTimes(1);
      const [[, popUpReviewers]] = popUpSpy.mock.calls;
      expect(popUpReviewers.map((reviewer) => reviewer.userId)).toEqual([requestedReviewer.userId]);
    });
  });

  describe('global car filter', () => {
    let carAId: string;
    let carBId: string;
    let otherUser: User;

    beforeEach(async () => {
      // The reviewing user (user) cannot be the submitter of scope CRs they review so otherUser is used  .
      otherUser = await createTestUser(aquamanLeadership, orgId);

      const carA = await createTestCar(orgId, user.userId, 0);
      carAId = carA.carId;
      const carB = await createTestCar(orgId, user.userId, 1);
      carBId = carB.carId;

      // Project under car A: WBS 0.1.0, project.carId = carAId, lead/manager = user
      await createTestProject(user, orgId, undefined, carAId, 0, 1);
      // Project under car B: WBS 0.2.0, project.carId = carBId, lead/manager = user
      await createTestProject(user, orgId, undefined, carBId, 0, 2);
    });

    describe('getAllChangeRequests', () => {
      it('respects the global car filter and returns only CRs for the selected car', async () => {
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 1, 0, 'reason', organization);
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 2, 0, 'reason', organization);

        const results = await ChangeRequestsService.getAllChangeRequests(organization, carAId);

        expect(results).toHaveLength(1);
        expect(results[0].wbsNum?.projectNumber).toBe(1); // car A's project
      });

      it('returns all CRs when no car is selected', async () => {
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 1, 0, 'reason', organization);
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 2, 0, 'reason', organization);

        const results = await ChangeRequestsService.getAllChangeRequests(organization);

        expect(results).toHaveLength(2);
      });
    });

    describe('getToReviewChangeRequests', () => {
      it('respects the global car filter and returns only to-review CRs for the selected car', async () => {
        await ChangeRequestsService.createStandardChangeRequest(otherUser, 0, 1, 0, 'reason', organization);
        await ChangeRequestsService.createStandardChangeRequest(otherUser, 0, 2, 0, 'reason', organization);

        const results = await ChangeRequestsService.getToReviewChangeRequests(user, organization, carAId);

        expect(results).toHaveLength(1);
        expect(results[0].wbsNum?.projectNumber).toBe(1); // car A's project
      });

      it('returns all to-review CRs when no car is selected', async () => {
        await ChangeRequestsService.createStandardChangeRequest(otherUser, 0, 1, 0, 'reason', organization);
        await ChangeRequestsService.createStandardChangeRequest(otherUser, 0, 2, 0, 'reason', organization);

        const results = await ChangeRequestsService.getToReviewChangeRequests(user, organization);

        expect(results).toHaveLength(2);
      });
    });

    describe('getUnreviewedChangeRequests', () => {
      it('respects the global car filter and returns only unreviewed CRs for the selected car', async () => {
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 1, 0, 'reason', organization);
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 2, 0, 'reason', organization);

        const results = await ChangeRequestsService.getUnreviewedChangeRequests(user, undefined, organization, carAId);

        expect(results).toHaveLength(1);
        expect(results[0].wbsNum?.projectNumber).toBe(1); // car A's project
      });

      it('ignores the global car filter when a wbsNum is provided and returns CRs matching the wbsNum', async () => {
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 1, 0, 'reason', organization);
        await ChangeRequestsService.createStandardChangeRequest(user, 0, 2, 0, 'reason', organization);

        // wbsNum scopes to car A's project; carId points to car B - car filter should be ignored
        const wbsNum = { carNumber: 0, projectNumber: 1, workPackageNumber: 0 };
        const results = await ChangeRequestsService.getUnreviewedChangeRequests(user, wbsNum, organization, carBId);

        expect(results).toHaveLength(1);
        expect(results[0].wbsNum?.projectNumber).toBe(1); // car A's project
      });
    });

    describe('getApprovedChangeRequests', () => {
      it('respects the global car filter and returns only recent CRs for the selected car', async () => {
        const crA = await ChangeRequestsService.createStandardChangeRequest(user, 0, 1, 0, 'reason', organization);
        const crB = await ChangeRequestsService.createStandardChangeRequest(user, 0, 2, 0, 'reason', organization);

        const adminUser = await createTestUser(batmanAppAdmin, orgId);

        // getApprovedChangeRequests requires dateReviewed >= fiveDaysAgo - review both CRs to satisfy this
        await ChangeRequestsService.reviewChangeRequest(adminUser, crA.crId, false, organization, '');
        await ChangeRequestsService.reviewChangeRequest(adminUser, crB.crId, false, organization, '');

        const results = await ChangeRequestsService.getApprovedChangeRequests(user, undefined, organization, carAId);

        expect(results).toHaveLength(1);
        expect(results[0].wbsNum?.projectNumber).toBe(1); // car A's project
      }, 15000);

      it('ignores the global car filter when a wbsNum is provided and returns CRs matching the wbsNum', async () => {
        const crA = await ChangeRequestsService.createStandardChangeRequest(user, 0, 1, 0, 'reason', organization);
        const crB = await ChangeRequestsService.createStandardChangeRequest(user, 0, 2, 0, 'reason', organization);

        const adminUser = await createTestUser(batmanAppAdmin, orgId);

        // getApprovedChangeRequests requires dateReviewed >= fiveDaysAgo - review both CRs to satisfy this
        await ChangeRequestsService.reviewChangeRequest(adminUser, crA.crId, false, organization, '');
        await ChangeRequestsService.reviewChangeRequest(adminUser, crB.crId, false, organization, '');

        // wbsNum scopes to car A's project; carId points to car B - car filter should be ignored
        const wbsNum = { carNumber: 0, projectNumber: 1, workPackageNumber: 0 };
        const results = await ChangeRequestsService.getApprovedChangeRequests(user, wbsNum, organization, carBId);

        expect(results).toHaveLength(1);
        expect(results[0].wbsNum?.projectNumber).toBe(1); // car A's project
      }, 15000);
    });
  });

  describe('Stage Gate Change Requests', () => {
    it('sets work package status to COMPLETE on stage gate', async () => {
      await ChangeRequestsService.createStageGateChangeRequest(user, 2, 1, 1, true, new Date(), organization);

      const updatedWbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(updatedWbs?.status).toEqual(WBS_Element_Status.COMPLETE);
    });

    it('updates work package duration based on dateCompleted', async () => {
      const wp = await prisma.work_Package.findUnique({ where: { workPackageId } });
      const originalDuration = wp!.duration;

      // dateCompleted 2 weeks beyond current end date
      const dateCompleted = new Date(startDate);
      dateCompleted.setDate(dateCompleted.getDate() + (originalDuration + 2) * 7);

      await ChangeRequestsService.createStageGateChangeRequest(user, 2, 1, 1, true, dateCompleted, organization);

      const updatedWp = await prisma.work_Package.findUnique({ where: { workPackageId } });
      expect(updatedWp?.duration).toEqual(originalDuration + 2);
    });

    it('throws an error when dateCompleted is before startDate', async () => {
      const dateCompleted = new Date(startDate);
      dateCompleted.setDate(dateCompleted.getDate() - 7);

      await expect(
        ChangeRequestsService.createStageGateChangeRequest(user, 2, 1, 1, true, dateCompleted, organization)
      ).rejects.toThrow('Date completed cannot be before the work package start date');
    });

    it('leaves duration unchanged when dateCompleted matches existing end date', async () => {
      const wp = await prisma.work_Package.findUnique({ where: { workPackageId } });
      const originalDuration = wp!.duration;

      const dateCompleted = new Date(startDate);
      dateCompleted.setDate(dateCompleted.getDate() + originalDuration * 7);

      await ChangeRequestsService.createStageGateChangeRequest(user, 2, 1, 1, true, dateCompleted, organization);

      const updatedWp = await prisma.work_Package.findUnique({ where: { workPackageId } });
      expect(updatedWp?.duration).toEqual(originalDuration);
    });

    it('creates a change record for duration when it changes', async () => {
      const wp = await prisma.work_Package.findUnique({ where: { workPackageId } });
      const originalDuration = wp!.duration;

      const dateCompleted = new Date(startDate);
      dateCompleted.setDate(dateCompleted.getDate() + (originalDuration + 2) * 7);

      const crId = await ChangeRequestsService.createStageGateChangeRequest(
        user,
        2,
        1,
        1,
        true,
        dateCompleted,
        organization
      );

      const changes = await prisma.change.findMany({ where: { changeRequestId: crId } });
      const durationChange = changes.find((c) => c.detail.includes('duration'));
      expect(durationChange).toBeDefined();
      expect(durationChange?.detail).toContain(originalDuration.toString());
      expect(durationChange?.detail).toContain((originalDuration + 2).toString());
    });

    it('does not create a duration change record when duration is unchanged', async () => {
      const wp = await prisma.work_Package.findUnique({ where: { workPackageId } });
      const originalDuration = wp!.duration;

      const dateCompleted = new Date(startDate);
      dateCompleted.setDate(dateCompleted.getDate() + originalDuration * 7);

      const crId = await ChangeRequestsService.createStageGateChangeRequest(
        user,
        2,
        1,
        1,
        true,
        dateCompleted,
        organization
      );

      const changes = await prisma.change.findMany({ where: { changeRequestId: crId } });
      const durationChange = changes.find((c) => c.detail.includes('duration'));
      expect(durationChange).toBeUndefined();
    });

    it('does not leave a change request behind when creating the stage gate fails', async () => {
      const crCountBefore = await prisma.change_Request.count({ where: { wbsElementId: wpWbsElementId } });

      const dateCompleted = new Date(startDate);
      dateCompleted.setDate(dateCompleted.getDate() - 7);

      await expect(
        ChangeRequestsService.createStageGateChangeRequest(user, 2, 1, 1, true, dateCompleted, organization)
      ).rejects.toThrow('Date completed cannot be before the work package start date');

      const crCountAfter = await prisma.change_Request.count({ where: { wbsElementId: wpWbsElementId } });
      expect(crCountAfter).toEqual(crCountBefore);

      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(wbs?.status).not.toEqual(WBS_Element_Status.COMPLETE);
    });

    it('leaves the change request unreviewed when approving the stage gate fails, and it can be approved again', async () => {
      // move the start date into the future so approving today fails the date check
      const futureStart = new Date();
      futureStart.setDate(futureStart.getDate() + 14);
      await prisma.work_Package.update({ where: { workPackageId }, data: { startDate: futureStart } });

      // create an unreviewed stage gate CR directly, since the service would auto-approve it
      const numChangeRequests = await prisma.change_Request.count({ where: { organizationId: orgId } });
      const cr = await prisma.change_Request.create({
        data: {
          submitter: { connect: { userId: user.userId } },
          wbsElement: { connect: { wbsElementId: wpWbsElementId } },
          type: CR_Type.STAGE_GATE,
          stageGateChangeRequest: { create: { leftoverBudget: 0, confirmDone: true } },
          organization: { connect: { organizationId: orgId } },
          identifier: numChangeRequests + 1
        }
      });

      await expect(
        ChangeRequestsService.reviewChangeRequest(user, cr.crId, true, organization, 'approving')
      ).rejects.toThrow('Date completed cannot be before the work package start date');

      // nothing from the failed review was saved
      const failedCR = await prisma.change_Request.findUnique({ where: { crId: cr.crId } });
      expect(failedCR?.currentReviewId).toBeNull();
      // the review row rolled back with the rest of the transaction
      expect(await prisma.change_Request_Review.count({ where: { changeRequestId: cr.crId } })).toEqual(0);

      const changes = await prisma.change.findMany({ where: { changeRequestId: cr.crId } });
      expect(changes).toHaveLength(0);

      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(wbs?.status).not.toEqual(WBS_Element_Status.COMPLETE);

      // once the problem is fixed, the same CR can still be approved
      await prisma.work_Package.update({ where: { workPackageId }, data: { startDate } });
      await ChangeRequestsService.reviewChangeRequest(user, cr.crId, true, organization, 'approving');

      const approvedWbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(approvedWbs?.status).toEqual(WBS_Element_Status.COMPLETE);
    }, 15000);
  });

  describe('Standard Change Requests', () => {
    beforeEach(async () => {
      // no stage, so the tests can pass null and keep it unchanged
      await prisma.work_Package.update({ where: { workPackageId }, data: { stage: null } });
    });

    // proposes renaming the work package and keeps everything else the same
    const renameProposal = async (leadId?: string): Promise<WorkPackageProposedChangesCreateArgs> => {
      const current = await currentWorkPackage();
      return {
        name: 'Renamed Work Package',
        leadId: leadId ?? current.leadId ?? undefined,
        managerId: current.managerId ?? undefined,
        startDate: current.startDate,
        duration: current.duration,
        stage: undefined,
        descriptionBullets: current.descriptionBullets,
        blockedBy: [],
        links: []
      };
    };

    it('does not leave a change request behind when creating a standard CR fails validation', async () => {
      const crCountBefore = await prisma.change_Request.count({ where: { wbsElementId: wpWbsElementId } });

      await expect(
        ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'testing',
          organization,
          undefined,
          undefined,
          await renameProposal('not-a-real-user')
        )
      ).rejects.toThrow();

      const crCountAfter = await prisma.change_Request.count({ where: { wbsElementId: wpWbsElementId } });
      expect(crCountAfter).toEqual(crCountBefore);
    });

    it('leaves a standard CR unreviewed when applying it fails, and it can be approved again', async () => {
      const cr = await ChangeRequestsService.createStandardChangeRequest(
        user,
        2,
        1,
        1,
        'testing',
        organization,
        undefined,
        undefined,
        await renameProposal()
      );

      // make applying the proposed changes fail after the review has been saved inside the transaction
      const editSpy = vi.spyOn(WorkPackagesService, 'editWorkPackage').mockRejectedValueOnce(new Error('apply failed'));
      await expect(
        ChangeRequestsService.reviewChangeRequest(user, cr.crId, true, organization, 'approving')
      ).rejects.toThrow('apply failed');
      editSpy.mockRestore();

      // the review rolled back, so the CR is still unreviewed and nothing was applied
      const failedCR = await prisma.change_Request.findUnique({ where: { crId: cr.crId } });
      expect(failedCR?.currentReviewId).toBeNull();
      expect(await prisma.change_Request_Review.count({ where: { changeRequestId: cr.crId } })).toEqual(0);
      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(wbs?.name).not.toEqual('Renamed Work Package');

      // with nothing failing, the same CR can still be approved
      await ChangeRequestsService.reviewChangeRequest(user, cr.crId, true, organization, 'approving');

      const approvedWbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(approvedWbs?.name).toEqual('Renamed Work Package');
      const changes = await prisma.change.findMany({ where: { changeRequestId: cr.crId } });
      expect(changes.length).toBeGreaterThan(0);
    }, 15000);

    describe('unmarked blocker flag', () => {
      // proposes pushing the work package back two weeks, with the unmarked blocker box set as given
      const timelineProposal = async (
        timelineChangeFromUnmarkedBlocker?: boolean
      ): Promise<WorkPackageProposedChangesCreateArgs> => {
        const proposal = await renameProposal();
        return { ...proposal, duration: proposal.duration + 2, timelineChangeFromUnmarkedBlocker };
      };

      it('saves the flag when the timeline changes and it is checked', async () => {
        const cr = await ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'blocked by a late work package',
          organization,
          undefined,
          undefined,
          await timelineProposal(true)
        );

        expect(cr.workPackageProposedChanges?.timelineChangeFromUnmarkedBlocker).toBe(true);
      });

      it('saves false when the timeline changes and it is not checked', async () => {
        const cr = await ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'pushing it back',
          organization,
          undefined,
          undefined,
          await timelineProposal(false)
        );

        expect(cr.workPackageProposedChanges?.timelineChangeFromUnmarkedBlocker).toBe(false);
      });

      it('saves false when the flag is left out', async () => {
        const cr = await ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'pushing it back',
          organization,
          undefined,
          undefined,
          await timelineProposal()
        );

        expect(cr.workPackageProposedChanges?.timelineChangeFromUnmarkedBlocker).toBe(false);
      });

      it('forces the flag to false when the start date and duration do not change', async () => {
        // same timeline, only the name changes
        const proposal = { ...(await renameProposal()), timelineChangeFromUnmarkedBlocker: true };

        const cr = await ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'renaming it',
          organization,
          undefined,
          undefined,
          proposal
        );

        expect(cr.workPackageProposedChanges?.timelineChangeFromUnmarkedBlocker).toBe(false);
      });
    });
  });

  describe('buildCRDiff', () => {
    // an existing work package starting 2026-01-05 and running 3 weeks
    const currentWbs = {
      name: 'WP',
      leadId: null,
      managerId: null,
      links: [],
      workPackage: { startDate: new Date('2026-01-05'), duration: 3, stage: null },
      descriptionBullets: []
    };

    const proposal = (
      startDate: string,
      timelineChangeFromUnmarkedBlocker: boolean
    ): WorkPackageProposedChangesCreateArgs => ({
      name: 'WP',
      startDate,
      duration: 3,
      blockedBy: [],
      descriptionBullets: [],
      links: [],
      timelineChangeFromUnmarkedBlocker
    });

    it('notes an unmarked blocker when the timeline changes', () => {
      expect(buildCRDiff(currentWbs, proposal('2026-01-12', true))).toContain(
        '+ Timeline change from unmarked blocker: Yes'
      );
    });

    it('leaves the unmarked blocker out when the timeline did not change', () => {
      expect(buildCRDiff(currentWbs, proposal('2026-01-05', true))).not.toContain('unmarked blocker');
    });

    it('leaves the unmarked blocker out when the box is not checked', () => {
      expect(buildCRDiff(currentWbs, proposal('2026-01-12', false))).not.toContain('unmarked blocker');
    });
  });

  describe('Direct Edits', () => {
    beforeEach(async () => {
      // no stage, and a midnight UTC start date, so passing the current values back really changes nothing
      await prisma.work_Package.update({
        where: { workPackageId },
        data: { stage: null, startDate: new Date(startDate.toISOString().split('T')[0]) }
      });
    });

    it('does not create a change request when a direct edit changes nothing', async () => {
      const current = await currentWorkPackage();
      const crCountBefore = await prisma.change_Request.count({ where: { wbsElementId: wpWbsElementId } });

      await WorkPackagesService.editWorkPackage(
        user,
        workPackageId,
        current.name,
        null,
        null,
        current.startDate,
        current.duration,
        [],
        current.descriptionBullets,
        current.leadId,
        current.managerId,
        organization
      );

      const crCountAfter = await prisma.change_Request.count({ where: { wbsElementId: wpWbsElementId } });
      expect(crCountAfter).toEqual(crCountBefore);
    });

    it('records a direct minor edit under one auto-approved change request', async () => {
      const current = await currentWorkPackage();

      await WorkPackagesService.editWorkPackage(
        user,
        workPackageId,
        'Renamed Work Package',
        null,
        null,
        current.startDate,
        current.duration,
        [],
        current.descriptionBullets,
        current.leadId,
        current.managerId,
        organization
      );

      const minorEditCRs = await prisma.change_Request.findMany({
        where: { wbsElementId: wpWbsElementId, type: CR_Type.NON_MEANINGFUL },
        include: { changes: true, currentReview: true }
      });
      expect(minorEditCRs).toHaveLength(1);
      // the submitter's auto-approval is kept as its review
      expect(minorEditCRs[0].currentReview?.accepted).toBe(true);
      expect(minorEditCRs[0].currentReview?.reviewerId).toBe(user.userId);
      expect(minorEditCRs[0].changes).toHaveLength(1);
      expect(minorEditCRs[0].changes[0].detail).toContain('Renamed Work Package');

      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(wbs?.name).toEqual('Renamed Work Package');
    });
  });

  describe('Cascade Timeline Change Notifications', () => {
    let lead: User;
    let manager: User;
    let projectId: string;
    // 2.1.2 is blocked by 2.1.1, the work package whose timeline changes
    let dependent: Awaited<ReturnType<typeof createTestWorkPackage>>;

    // makes a work package wait on another one
    const block = async (blockedWorkPackageId: string, blockerWbsElementId: string) =>
      prisma.work_Package.update({
        where: { workPackageId: blockedWorkPackageId },
        data: { blockedBy: { connect: { wbsElementId: blockerWbsElementId } } }
      });

    // a team with the given channel on the given project
    const addTeam = async (teamName: string, slackId: string, toProjectId: string) => {
      const team = await prisma.team.create({
        data: {
          teamName,
          organizationId: orgId,
          slackId,
          description: 'Test',
          financeTeam: false,
          operationsTeam: false,
          headId: user.userId
        }
      });
      await prisma.project.update({
        where: { projectId: toProjectId },
        data: { teams: { connect: { teamId: team.teamId } } }
      });
    };

    // 2.1.1 moving from its current timeline (starts 2024-01-01, 4 weeks) to a new one
    const upstreamChange = (newStartDate: Date, newDuration: number): WorkPackageTimelineChange => ({
      wbsElementId: wpWbsElementId,
      organizationId: orgId,
      name: 'WP 2.1.1',
      wbsNum: { carNumber: 2, projectNumber: 1, workPackageNumber: 1 },
      oldStartDate: startDate,
      oldDuration: 4,
      newStartDate,
      newDuration
    });

    const timeline = (start: Date, duration: number) =>
      `${formatDateOnly(start)} - ${formatDateOnly(calculateEndDate(start, duration))}`;

    beforeEach(async () => {
      lead = await createTestUser(aquamanLeadership, orgId);
      manager = await createTestUser(flashAdmin, orgId);
      await prisma.user_Settings.create({ data: { userId: lead.userId, slackId: 'LEAD_SLACK_ID' } });
      await prisma.user_Settings.create({ data: { userId: manager.userId, slackId: 'MANAGER_SLACK_ID' } });

      const upstreamWp = await prisma.work_Package.findUniqueOrThrow({ where: { workPackageId } });
      ({ projectId } = upstreamWp);
      dependent = await createTestWorkPackage(user, orgId, projectId, 2, 1, 2);
      await prisma.wBS_Element.update({
        where: { wbsElementId: dependent.wbsElementId },
        data: { leadId: lead.userId, managerId: manager.userId }
      });
      await addTeam('Cascade Team', 'TEAM_CHANNEL', projectId);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    describe('sendCascadeTimelineChangeNotification', () => {
      beforeEach(() => {
        // the helper only sends in production
        vi.stubEnv('NODE_ENV', 'production');
      });

      it('pings the lead and manager of a dependent work package in its team channel', async () => {
        await block(dependent.workPackageId, wpWbsElementId);
        const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue(undefined);
        const newStartDate = new Date('2024-01-15');

        await sendCascadeTimelineChangeNotification(upstreamChange(newStartDate, 4));

        expect(sendMessageSpy).toHaveBeenCalledTimes(1);
        const [[channel, message, link]] = sendMessageSpy.mock.calls;
        expect(channel).toEqual('TEAM_CHANNEL');
        expect(message).toContain('<@LEAD_SLACK_ID> <@MANAGER_SLACK_ID>');
        expect(message).toContain(`changed its timeline from ${timeline(startDate, 4)} to ${timeline(newStartDate, 4)}`);
        expect(link).toEqual('https://finishlinebyner.com/projects/2.1.2');
      });

      it('only notifies work packages directly blocked by the changed one', async () => {
        // 2.1.1 -> 2.1.2 -> 2.1.3, only 2.1.2 waits on 2.1.1 directly
        const furtherDependent = await createTestWorkPackage(user, orgId, projectId, 2, 1, 3);
        await block(dependent.workPackageId, wpWbsElementId);
        await block(furtherDependent.workPackageId, dependent.wbsElementId);
        const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue(undefined);

        await sendCascadeTimelineChangeNotification(upstreamChange(startDate, 6));

        const links = sendMessageSpy.mock.calls.map((call) => call[2]);
        expect(links).toEqual(['https://finishlinebyner.com/projects/2.1.2']);
      });

      it("also pings the heads of the dependent work package's teams", async () => {
        // user is the head of the cascade team
        await prisma.user_Settings.create({ data: { userId: user.userId, slackId: 'HEAD_SLACK_ID' } });
        await block(dependent.workPackageId, wpWbsElementId);
        const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue(undefined);

        await sendCascadeTimelineChangeNotification(upstreamChange(startDate, 5));

        expect(sendMessageSpy).toHaveBeenCalledTimes(1);
        const [[, message]] = sendMessageSpy.mock.calls;
        expect(message).toContain('<@LEAD_SLACK_ID> <@MANAGER_SLACK_ID> <@HEAD_SLACK_ID>');
      });

      it('pings someone who is both lead and manager once', async () => {
        await prisma.wBS_Element.update({
          where: { wbsElementId: dependent.wbsElementId },
          data: { managerId: lead.userId }
        });
        await block(dependent.workPackageId, wpWbsElementId);
        const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue(undefined);

        await sendCascadeTimelineChangeNotification(upstreamChange(startDate, 5));

        expect(sendMessageSpy.mock.calls[0][1].match(/<@LEAD_SLACK_ID>/g)).toHaveLength(1);
      });

      it('does not send anything when the timeline did not change', async () => {
        await block(dependent.workPackageId, wpWbsElementId);
        const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue(undefined);

        await sendCascadeTimelineChangeNotification(upstreamChange(startDate, 4));

        expect(sendMessageSpy).toHaveBeenCalledTimes(0);
      });

      it('does not send anything when nothing depends on the work package', async () => {
        const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue(undefined);

        await sendCascadeTimelineChangeNotification(upstreamChange(startDate, 5));

        expect(sendMessageSpy).toHaveBeenCalledTimes(0);
      });
    });

    describe('change request reviews', () => {
      it('hands the new start date to the cascade notification when an activation is approved', async () => {
        const cascadeSpy = vi.spyOn(slackUtils, 'sendCascadeTimelineChangeNotification').mockResolvedValue();
        const newStartDate = new Date('2024-01-15');

        await ChangeRequestsService.createActivationChangeRequest(
          user,
          2,
          1,
          1,
          user.userId,
          user.userId,
          newStartDate,
          true,
          organization
        );

        expect(cascadeSpy).toHaveBeenCalledTimes(1);
        const [[change]] = cascadeSpy.mock.calls;
        expect(change.wbsElementId).toEqual(wpWbsElementId);
        expect(change.oldStartDate).toEqual(startDate);
        expect(change.newStartDate).toEqual(newStartDate);
      });

      it('does not notify dependents when an activation moves the start date within the buffer', async () => {
        const cascadeSpy = vi.spyOn(slackUtils, 'sendCascadeTimelineChangeNotification').mockResolvedValue();

        // two days after the 2024-01-01 start, inside the organization's activation buffer
        await ChangeRequestsService.createActivationChangeRequest(
          user,
          2,
          1,
          1,
          user.userId,
          user.userId,
          new Date('2024-01-03'),
          true,
          organization
        );

        expect(cascadeSpy).toHaveBeenCalledTimes(0);
      });

      it('hands the new duration to the cascade notification when a stage gate is approved', async () => {
        const cascadeSpy = vi.spyOn(slackUtils, 'sendCascadeTimelineChangeNotification').mockResolvedValue();
        // two weeks after the 2024-01-01 start, so the 4 week duration becomes 2
        await ChangeRequestsService.createStageGateChangeRequest(user, 2, 1, 1, true, new Date('2024-01-15'), organization);

        expect(cascadeSpy).toHaveBeenCalledTimes(1);
        const [[change]] = cascadeSpy.mock.calls;
        expect(change.oldDuration).toEqual(4);
        expect(change.newDuration).toEqual(2);
      });

      // proposes a new timeline for 2.1.1 and keeps everything else the same
      const timelineProposal = async (): Promise<WorkPackageProposedChangesCreateArgs> => {
        const wp = await prisma.work_Package.findUniqueOrThrow({
          where: { workPackageId },
          include: { wbsElement: true }
        });
        return {
          name: wp.wbsElement.name,
          leadId: wp.wbsElement.leadId ?? undefined,
          managerId: wp.wbsElement.managerId ?? undefined,
          startDate: '2024-02-01',
          duration: 6,
          stage: undefined,
          descriptionBullets: [],
          blockedBy: [],
          links: []
        };
      };

      it('hands the new timeline to the cascade notification when a standard CR is approved', async () => {
        await prisma.work_Package.update({ where: { workPackageId }, data: { stage: null } });
        const cr = await ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'pushing it back',
          organization,
          undefined,
          undefined,
          await timelineProposal()
        );
        const cascadeSpy = vi.spyOn(slackUtils, 'sendCascadeTimelineChangeNotification').mockResolvedValue();

        await ChangeRequestsService.reviewChangeRequest(user, cr.crId, true, organization, 'approved');

        expect(cascadeSpy).toHaveBeenCalledTimes(1);
        const [[change]] = cascadeSpy.mock.calls;
        expect(change.newStartDate).toEqual(new Date('2024-02-01'));
        expect(change.oldDuration).toEqual(4);
        expect(change.newDuration).toEqual(6);
      }, 15000);

      it('does not notify anyone when a standard CR is denied', async () => {
        await prisma.work_Package.update({ where: { workPackageId }, data: { stage: null } });
        const cr = await ChangeRequestsService.createStandardChangeRequest(
          user,
          2,
          1,
          1,
          'pushing it back',
          organization,
          undefined,
          undefined,
          await timelineProposal()
        );
        const cascadeSpy = vi.spyOn(slackUtils, 'sendCascadeTimelineChangeNotification').mockResolvedValue();

        await ChangeRequestsService.reviewChangeRequest(user, cr.crId, false, organization, 'denied');

        expect(cascadeSpy).toHaveBeenCalledTimes(0);
      });
    });
  });
});
