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
import WorkPackagesService from '../../src/services/work-packages.services.js';
import { ProjectProposedChangesCreateArgs, WorkPackageProposedChangesCreateArgs } from 'shared';
import { vi } from 'vitest';
import * as slackUtils from '../../src/utils/slack.utils.js';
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
        where: { crId: changeRequestId }
      });

      expect(updatedCR?.reviewerId).toBe(nonRequestedLeadership.userId);
      expect(updatedCR?.accepted).toBe(false);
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
        where: { crId: changeRequestId }
      });

      expect(updatedCR?.reviewerId).toBe(leadershipUser1.userId);
      expect(updatedCR?.accepted).toBe(false);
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
        where: { crId: changeRequestId }
      });

      expect(updatedCR?.reviewerId).toBe(leadershipUser2.userId);
      expect(updatedCR?.accepted).toBe(false);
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
    });

    it('reopens a declined CR with the edited proposed changes and keeps the decline in its history', async () => {
      await decline(crId);
      // submitted earlier, so the resubmit visibly moves it forward
      const declined = await prisma.change_Request.update({
        where: { crId },
        data: { dateSubmitted: new Date('2025-01-01') }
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
        include: { wbsProposedChanges: true, requestedReviewers: true, previousReviews: true }
      });
      expect(resubmitted.accepted).toBeNull();
      expect(resubmitted.reviewerId).toBeNull();
      expect(resubmitted.dateReviewed).toBeNull();
      expect(resubmitted.reviewNotes).toBeNull();
      expect(resubmitted.why).toBe('Edited why');
      expect(resubmitted.identifier).toBe(declined.identifier);
      expect(resubmitted.dateSubmitted.getTime()).toBeGreaterThan(declined.dateSubmitted.getTime());
      expect(resubmitted.requestedReviewers.map((reviewer) => reviewer.userId)).toEqual([requestedReviewer.userId]);
      expect(resubmitted.wbsProposedChanges?.name).toBe('Edited name');
      expect(resubmitted.wbsProposedChangesId).not.toBe(declined.wbsProposedChangesId);

      expect(resubmitted.previousReviews).toHaveLength(1);
      expect(resubmitted.previousReviews[0]).toMatchObject({
        reviewerId: reviewerUser.userId,
        accepted: false,
        reviewNotes: 'Needs work',
        dateReviewed: declined.dateReviewed,
        // the review keeps the proposed changes that were declined
        wbsProposedChangesId: declined.wbsProposedChangesId
      });

      const oldProposedChanges = await prisma.wbs_Proposed_Changes.findUniqueOrThrow({
        where: { wbsProposedChangesId: declined.wbsProposedChangesId! }
      });
      expect(oldProposedChanges.dateDeleted).not.toBeNull();
    });

    it('returns the earlier decline, and what was declined, with the change request', async () => {
      await decline(crId);

      await ChangeRequestsService.resubmitChangeRequest(
        user,
        crId,
        'Edited why',
        organization,
        undefined,
        wpChanges('Edited name')
      );

      const shown = await ChangeRequestsService.getChangeRequestByID(crId, organization);
      expect(shown.previousReviews?.map((review) => [review.reviewer.userId, review.accepted, review.reviewNotes])).toEqual([
        [reviewerUser.userId, false, 'Needs work']
      ]);
      expect(shown.previousReviews?.[0].workPackageProposedChanges?.name).toBe('Original name');
      expect(shown.workPackageProposedChanges?.name).toBe('Edited name');
    });

    it('keeps the existing proposed changes when none are sent', async () => {
      await decline(crId);
      const declined = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });

      await ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization);

      const resubmitted = await prisma.change_Request.findUniqueOrThrow({ where: { crId } });
      expect(resubmitted.accepted).toBeNull();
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
      expect(resubmitted.accepted).toBeNull();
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
      await prisma.change_Request.update({
        where: { crId },
        data: { accepted: true, dateReviewed: new Date(), reviewerId: reviewerUser.userId }
      });

      await expect(ChangeRequestsService.resubmitChangeRequest(user, crId, 'Edited why', organization)).rejects.toThrow(
        new HttpException(400, 'Only declined change requests can be resubmitted')
      );
    });

    it('rejects a declined CR that is not a standard CR', async () => {
      await prisma.change_Request.update({ where: { crId }, data: { accepted: false, type: CR_Type.ACTIVATION } });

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
      expect(failedCR?.dateReviewed).toBeNull();
      expect(failedCR?.reviewerId).toBeNull();
      expect(failedCR?.accepted).not.toBe(true);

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
      expect(failedCR?.dateReviewed).toBeNull();
      expect(failedCR?.accepted).not.toBe(true);
      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(wbs?.name).not.toEqual('Renamed Work Package');

      // with nothing failing, the same CR can still be approved
      await ChangeRequestsService.reviewChangeRequest(user, cr.crId, true, organization, 'approving');

      const approvedWbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(approvedWbs?.name).toEqual('Renamed Work Package');
      const changes = await prisma.change.findMany({ where: { changeRequestId: cr.crId } });
      expect(changes.length).toBeGreaterThan(0);
    }, 15000);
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
        include: { changes: true }
      });
      expect(minorEditCRs).toHaveLength(1);
      expect(minorEditCRs[0].accepted).toBe(true);
      expect(minorEditCRs[0].changes).toHaveLength(1);
      expect(minorEditCRs[0].changes[0].detail).toContain('Renamed Work Package');

      const wbs = await prisma.wBS_Element.findUnique({ where: { wbsElementId: wpWbsElementId } });
      expect(wbs?.name).toEqual('Renamed Work Package');
    });
  });
});
