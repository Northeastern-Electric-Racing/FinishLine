import { Prisma } from '@prisma/client';
import { getBaseUserQueryArgs, getUserQueryArgs } from './user.query-args.js';
import { getBaseWorkPackageQueryArgs } from './work-packages.query-args.js';
import { getReimbursementProductOtherReasonQueryArgs } from './reimbursement-product-other-reason.query-args.js';
import { getAccountCodeQueryArgs } from './account-code.query-args.js';
import { getBaseTeamQueryArgs } from './teams.query-args.js';

export type ChangeRequestQueryArgs = ReturnType<typeof getChangeRequestQueryArgs>;
export type ChangeRequestWithProjectAndWorkPackageQueryArgs = ReturnType<
  typeof getChangeRequestWithProjectAndWorkPackageQueryArgs
>;
export type WbsProposedChangeQueryArgs = ReturnType<typeof getWbsProposedChangesQueryArgs>;
export type ChangeRequestManyQueryArgs = ReturnType<typeof getManyChangeRequestQueryArgs>;
export type WorkPackageProposedChangesQueryArgs = ReturnType<typeof getWorkPackageProposedChangesQueryArgs>;
export type ProjectProposedChangesQueryArgs = ReturnType<typeof getProjectProposedChangesQueryArgs>;

// the review that decides the change request's status; null while it waits for review
const getCurrentReviewQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Change_Request_ReviewDefaultArgs>()({
    select: {
      accepted: true,
      dateReviewed: true,
      reviewNotes: true,
      reviewer: getUserQueryArgs(organizationId)
    }
  });

const getProjectProposedChangesQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Project_Proposed_ChangesDefaultArgs>()({
    include: {
      teams: getBaseTeamQueryArgs(),
      car: { select: { wbsElement: { select: { carNumber: true } } } },
      workPackageProposedChanges: getWorkPackageProposedChangesQueryArgs(organizationId)
    }
  });

const getWorkPackageProposedChangesQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Work_Package_Proposed_ChangesDefaultArgs>()({
    select: {
      workPackageProposedChangesId: true,
      startDate: true,
      duration: true,
      stage: true,
      timelineChangeFromUnmarkedBlocker: true,
      wbsProposedChanges: {
        select: {
          name: true,
          status: true,
          links: {
            where: { dateDeleted: null },
            select: {
              linkId: true,
              url: true,
              linkType: {
                select: {
                  name: true,
                  required: true,
                  iconName: true,
                  isOnGuestHomePage: true,
                  isOnNewMemberDashboard: true,
                  isOnOnboardingDashboard: true
                }
              }
            }
          },
          proposedDescriptionBulletChanges: {
            where: { dateDeleted: null },
            select: {
              descriptionId: true,
              detail: true,
              dateAdded: true,
              dateDeleted: true,
              dateTimeChecked: true,
              descriptionBulletType: { select: { name: true } },
              userChecked: getUserQueryArgs(organizationId)
            }
          },
          lead: getUserQueryArgs(organizationId),
          manager: getUserQueryArgs(organizationId)
        }
      },
      blockedBy: true
    }
  });

const getWbsProposedChangesQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Wbs_Proposed_ChangesDefaultArgs>()({
    select: {
      wbsProposedChangesId: true,
      name: true,
      status: true,
      leadId: true,
      managerId: true,
      links: {
        where: { dateDeleted: null },
        select: {
          linkId: true,
          url: true,
          linkType: {
            select: {
              name: true,
              required: true,
              iconName: true,
              isOnGuestHomePage: true,
              isOnNewMemberDashboard: true,
              isOnOnboardingDashboard: true
            }
          }
        }
      },
      proposedDescriptionBulletChanges: {
        where: { dateDeleted: null },
        select: {
          descriptionId: true,
          detail: true,
          dateAdded: true,
          dateDeleted: true,
          dateTimeChecked: true,
          descriptionBulletType: { select: { name: true } },
          userChecked: getUserQueryArgs(organizationId)
        }
      },
      lead: getUserQueryArgs(organizationId),
      manager: getUserQueryArgs(organizationId),
      projectProposedChanges: {
        select: {
          projectProposedChangesId: true,
          wbsProposedChangesId: true,
          carId: true,
          summary: true,
          budget: true,
          teams: getBaseTeamQueryArgs(),
          car: { select: { wbsElement: { select: { carNumber: true } } } },
          workPackageProposedChanges: getWorkPackageProposedChangesQueryArgs(organizationId)
        }
      },
      workPackageProposedChanges: getWorkPackageProposedChangesQueryArgs(organizationId)
    }
  });

export const getChangeRequestQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Change_RequestDefaultArgs>()({
    include: {
      submitter: getUserQueryArgs(organizationId),
      wbsElement: true,
      category: getReimbursementProductOtherReasonQueryArgs(organizationId),
      accountCode: getAccountCodeQueryArgs(organizationId),
      currentReview: getCurrentReviewQueryArgs(organizationId),
      changes: {
        where: { wbsElement: { dateDeleted: null } },
        include: {
          implementer: getUserQueryArgs(organizationId),
          wbsElement: true
        }
      },
      wbsProposedChanges: getWbsProposedChangesQueryArgs(organizationId),
      stageGateChangeRequest: true,
      activationChangeRequest: {
        include: { lead: getUserQueryArgs(organizationId), manager: getUserQueryArgs(organizationId) }
      },
      budgetChangeRequest: true,
      deletedBy: getUserQueryArgs(organizationId),
      requestedReviewers: getUserQueryArgs(organizationId)
    }
  });

export const getManyChangeRequestQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Change_RequestDefaultArgs>()({
    include: {
      submitter: getUserQueryArgs(organizationId),
      wbsElement: true,
      category: getReimbursementProductOtherReasonQueryArgs(organizationId),
      accountCode: getAccountCodeQueryArgs(organizationId),
      currentReview: getCurrentReviewQueryArgs(organizationId),
      stageGateChangeRequest: true,
      changes: true,
      activationChangeRequest: {
        include: { lead: getUserQueryArgs(organizationId), manager: getUserQueryArgs(organizationId) }
      },
      budgetChangeRequest: true,
      deletedBy: getUserQueryArgs(organizationId),
      requestedReviewers: getUserQueryArgs(organizationId),
      wbsProposedChanges: {
        select: {
          projectProposedChanges: { select: { budget: true } },
          workPackageProposedChanges: { select: { startDate: true, duration: true } }
        }
      }
    }
  });

export type ChangeRequestGuestQueryArgs = ReturnType<typeof getGuestChangeRequestQueryArgs>;

export const getGuestChangeRequestQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Change_RequestDefaultArgs>()({
    select: {
      crId: true,
      identifier: true,
      dateSubmitted: true,
      type: true,
      submitter: getUserQueryArgs(organizationId),
      currentReview: {
        select: {
          accepted: true,
          dateReviewed: true,
          reviewer: getUserQueryArgs(organizationId)
        }
      },
      changes: { select: { changeId: true } },
      wbsElement: {
        select: {
          carNumber: true,
          projectNumber: true,
          workPackageNumber: true,
          name: true,
          project: {
            select: {
              wbsElement: { select: { name: true } },
              teams: { select: { teamType: { select: { name: true } } } }
            }
          },
          workPackage: {
            select: {
              project: {
                select: {
                  wbsElement: { select: { name: true } },
                  teams: { select: { teamType: { select: { name: true } } } }
                }
              }
            }
          }
        }
      }
    }
  });

export const getChangeRequestWithProjectAndWorkPackageQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Change_RequestDefaultArgs>()({
    include: {
      submitter: getUserQueryArgs(organizationId),
      wbsElement: {
        include: {
          workPackage: {
            select: {
              ...getBaseWorkPackageQueryArgs().select,
              // teams are notified on slack and named by team type on the change request
              project: {
                select: {
                  wbsElement: { select: { name: true } },
                  teams: { select: { slackId: true, teamType: { select: { name: true } } } }
                }
              }
            }
          },
          project: { include: { teams: true } },
          descriptionBullets: { where: { dateDeleted: null } },
          links: { where: { dateDeleted: null } }
        }
      },
      category: getReimbursementProductOtherReasonQueryArgs(organizationId),
      accountCode: getAccountCodeQueryArgs(organizationId),
      currentReview: getCurrentReviewQueryArgs(organizationId),
      changes: {
        where: { wbsElement: { dateDeleted: null } },
        include: {
          implementer: getUserQueryArgs(organizationId),
          wbsElement: true,
          category: getReimbursementProductOtherReasonQueryArgs(organizationId),
          accountCode: getAccountCodeQueryArgs(organizationId)
        }
      },
      wbsProposedChanges: getWbsProposedChangesQueryArgs(organizationId),
      stageGateChangeRequest: true,
      activationChangeRequest: {
        include: { lead: getUserQueryArgs(organizationId), manager: getUserQueryArgs(organizationId) }
      },
      budgetChangeRequest: true,
      deletedBy: getUserQueryArgs(organizationId),
      requestedReviewers: getUserQueryArgs(organizationId),
      // every review, oldest first; the current one is the newest
      reviews: {
        orderBy: { dateReviewed: 'asc' },
        select: {
          reviewer: getBaseUserQueryArgs(),
          accepted: true,
          reviewNotes: true,
          dateReviewed: true,
          wbsProposedChangesId: true
        }
      }
    }
  });
