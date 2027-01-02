import { Change_Request, CR_Type, Prisma, WBS_Element_Status } from '@prisma/client';
import { SeedProcess } from '../processes/seed-process.js';
import { OrganizationOutput, OrganizationProcess } from './organization.process.js';
import { ProjectOutput, ProjectProcess } from './project.process.js';
import { UsersOutput, UsersProcess } from './user.process.js';
import { WorkPackageOutput, WorkPackageProcess } from './work-package.process.js';
import { DescriptionBulletProcess } from './description-bullet.process.js';
import { ConfigDataOutput, ConfigDataProcess } from './config-data.process.js';
import { TeamOutput, TeamProcess } from './team.process.js';
import { TeamJoinRequestProcess } from './team-join-request.process.js';
import { CarProcess } from './car.process.js';
import { CarOutput, DateRange } from '../context.js';
import { realNow } from '../seed-time.js';
import {
  buildAccountCodeChangeRequests,
  buildWbsChangeRequests,
  crCountForAccountCode,
  crCountForProject,
  crCountForWorkPackage,
  SeedCrActor,
  SeedCrParent,
  seedReviewOf
} from '../factories/change-request.factory.js';
import { WEEK_MS } from '../../utils/time.utils.js';

// Matches the car name the system-tests dev login (system-tests/cypress/support/commands.js)
// selects after logging in -- the "Change Requests To Review" home page section is filtered
// server-side to whichever car is selected, so the bootstrap admin's guaranteed reviews need to
// land on this car specifically, not just any car.
const LOGIN_CAR_NAME = 'NER-25';

type ChangeRequestInput = OrganizationOutput &
  ProjectOutput &
  UsersOutput &
  WorkPackageOutput &
  ConfigDataOutput &
  TeamOutput &
  CarOutput;

export type ChangeRequestOutput = {
  changeRequests: Change_Request[];
  changeRequestsByWbsElementId: Record<string, Change_Request[]>;
};

const changeRequestInclude = {
  activationChangeRequest: true,
  stageGateChangeRequest: true,
  budgetChangeRequest: true,
  // the review that decides its status; null while it's waiting for review
  currentReview: true,
  wbsProposedChanges: { include: { projectProposedChanges: true, workPackageProposedChanges: true } },
  wbsElement: { include: { workPackage: true, project: true } }
} satisfies Prisma.Change_RequestInclude;

type SeededChangeRequest = Prisma.Change_RequestGetPayload<{
  include: typeof changeRequestInclude;
}>;

export class ChangeRequestProcess extends SeedProcess<ChangeRequestInput, ChangeRequestOutput> {
  private identifierCounter = 1;

  dependencies() {
    return [
      OrganizationProcess,
      ProjectProcess,
      UsersProcess,
      WorkPackageProcess,
      ConfigDataProcess,
      TeamProcess,
      CarProcess,
      // Ensures the guest -> member promotions from approved join requests have already landed
      // in the shared `members` pool before this process picks CR submitters/reviewers from it.
      TeamJoinRequestProcess,
      DescriptionBulletProcess
    ];
  }

  private allocateIdentifiers(count: number): number[] {
    const identifiers = Array.from({ length: count }, (_, offset) => this.identifierCounter + offset);
    this.identifierCounter += count;
    return identifiers;
  }

  /**
   * Creates the change requests. A reviewed one is created with its review row, which is then made its current
   * review and linked to the proposed changes it was on, the same as reviewChangeRequest does
   */
  private async createChangeRequests(inputs: Prisma.Change_RequestCreateInput[]): Promise<SeededChangeRequest[]> {
    return Promise.all(
      inputs.map(async (data) => {
        const created = await this.prisma.change_Request.create({
          data,
          include: { ...changeRequestInclude, reviews: { select: { changeRequestReviewId: true } } }
        });

        const [review] = created.reviews;
        if (!review) return created;

        if (created.wbsProposedChangesId) {
          await this.prisma.change_Request_Review.update({
            where: { changeRequestReviewId: review.changeRequestReviewId },
            data: { wbsProposedChanges: { connect: { wbsProposedChangesId: created.wbsProposedChangesId } } }
          });
        }

        return this.prisma.change_Request.update({
          where: { crId: created.crId },
          data: { currentReview: { connect: { changeRequestReviewId: review.changeRequestReviewId } } },
          include: changeRequestInclude
        });
      })
    );
  }

  private async applyAcceptedWbsChanges(changeRequests: SeededChangeRequest[]): Promise<void> {
    const workPackageCrs = new Map<string, SeededChangeRequest[]>();

    for (const cr of changeRequests) {
      if (!cr.currentReview?.accepted || !cr.wbsElement?.workPackage) continue;
      if (cr.type !== CR_Type.ACTIVATION && cr.type !== CR_Type.STAGE_GATE && cr.type !== CR_Type.STANDARD) continue;

      const list = workPackageCrs.get(cr.wbsElement.wbsElementId) ?? [];
      list.push(cr);
      workPackageCrs.set(cr.wbsElement.wbsElementId, list);
    }

    await Promise.all(Array.from(workPackageCrs.values()).map((crs) => this.applyWorkPackageLifecycle(crs)));
  }
  /**
   * Replays every accepted ACTIVATION/STAGE_GATE/STANDARD CR for one work package in chronological
   * order. STANDARD CRs are folded into this same replay (rather than a separate pass) because
   * editWorkPackage unconditionally reverts a COMPLETE work package back to ACTIVE on any edit -
   * that only makes sense evaluated in the same chronological sequence as the CRs that drive
   * status via ACTIVATION/STAGE_GATE.
   */
  private async applyWorkPackageLifecycle(crs: SeededChangeRequest[]): Promise<void> {
    const [firstCr] = crs;
    const { wbsElement } = firstCr;
    const { workPackage } = wbsElement ?? {};

    if (!workPackage || !wbsElement) return;

    const ordered = [...crs].sort((a, b) => a.dateSubmitted.getTime() - b.dateSubmitted.getTime());

    let { startDate, duration, stage } = workPackage;
    let { leadId, managerId, name } = wbsElement;
    let status: WBS_Element_Status = WBS_Element_Status.INACTIVE;

    for (const cr of ordered) {
      const { type, activationChangeRequest, currentReview, dateSubmitted, wbsProposedChanges } = cr;

      if (type === CR_Type.ACTIVATION && activationChangeRequest) {
        ({ startDate, leadId, managerId } = activationChangeRequest);
        status = WBS_Element_Status.ACTIVE;
      } else if (type === CR_Type.STAGE_GATE) {
        const completedDate = currentReview?.dateReviewed ?? dateSubmitted;

        duration = Math.max(1, Math.round((completedDate.getTime() - startDate.getTime()) / WEEK_MS));

        status = WBS_Element_Status.COMPLETE;
      } else if (type === CR_Type.STANDARD && wbsProposedChanges) {
        ({ name, leadId, managerId } = wbsProposedChanges);
        if (wbsProposedChanges.workPackageProposedChanges) {
          ({ stage } = wbsProposedChanges.workPackageProposedChanges);
        }
        if (status === WBS_Element_Status.COMPLETE) {
          status = WBS_Element_Status.ACTIVE;
        }
      }
    }

    await this.prisma.work_Package.update({
      where: {
        workPackageId: workPackage.workPackageId
      },
      data: {
        startDate,
        duration,
        stage,
        wbsElement: {
          update: {
            name,
            leadId,
            managerId,
            status
          }
        }
      }
    });
  }

  /**
   * Both LEADERSHIP CRs and STANDARD CRs (via their proposed lead/manager) can change a WBS
   * element's lead/manager, so both are merged into one "latest accepted CR wins" comparison
   * per WBS element rather than picking a winner independently per type. Work-package-level
   * STANDARD CRs are excluded here since applyWorkPackageLifecycle already handles them (LEADERSHIP
   * CRs are never generated for work packages, so this function only ever runs for projects).
   */
  private async applyAcceptedLeadManagerChanges(changeRequests: SeededChangeRequest[]): Promise<void> {
    type LeadManagerCandidate = { dateSubmitted: Date; leadId: string | null; managerId: string | null };
    const latestByWbsElementId = new Map<string, LeadManagerCandidate>();

    const consider = (
      wbsElementId: string | null | undefined,
      dateSubmitted: Date,
      leadId: string | null,
      managerId: string | null
    ) => {
      if (!wbsElementId) return;
      const current = latestByWbsElementId.get(wbsElementId);
      if (!current || dateSubmitted >= current.dateSubmitted) {
        latestByWbsElementId.set(wbsElementId, { dateSubmitted, leadId, managerId });
      }
    };

    for (const cr of changeRequests) {
      if (!cr.currentReview?.accepted) continue;

      if (cr.type === CR_Type.STANDARD && cr.wbsProposedChanges && !cr.wbsElement?.workPackage) {
        consider(cr.wbsElementId, cr.dateSubmitted, cr.wbsProposedChanges.leadId, cr.wbsProposedChanges.managerId);
      }
    }

    await Promise.all(
      Array.from(latestByWbsElementId.entries()).map(([wbsElementId, { leadId, managerId }]) =>
        this.prisma.wBS_Element.update({
          where: { wbsElementId },
          data: { leadId, managerId }
        })
      )
    );
  }

  /**
   * Applies the non lead/manager fields a project-level STANDARD CR can propose (name/budget/summary)
   * using the latest accepted STANDARD CR per project. Work-package-level STANDARD CRs are handled by
   * applyWorkPackageLifecycle instead, since they interact with ACTIVATION/STAGE_GATE's status/stage
   * state machine. Description bullets/links are deliberately left untouched since the proposal always
   * copies them through unchanged (see buildStandardProposedChanges).
   */
  private async applyAcceptedStandardChanges(changeRequests: SeededChangeRequest[]): Promise<void> {
    const latestByWbsElementId = new Map<string, SeededChangeRequest>();

    for (const cr of changeRequests) {
      if (!cr.currentReview?.accepted || cr.type !== CR_Type.STANDARD || !cr.wbsElementId || !cr.wbsProposedChanges)
        continue;
      if (cr.wbsElement?.workPackage) continue;

      const current = latestByWbsElementId.get(cr.wbsElementId);
      if (!current || cr.dateSubmitted >= current.dateSubmitted) {
        latestByWbsElementId.set(cr.wbsElementId, cr);
      }
    }

    await Promise.all(
      Array.from(latestByWbsElementId.entries()).map(async ([wbsElementId, cr]) => {
        const proposal = cr.wbsProposedChanges;
        if (!proposal) return;

        await this.prisma.wBS_Element.update({
          where: { wbsElementId },
          data: { name: proposal.name }
        });

        if (proposal.projectProposedChanges && cr.wbsElement?.project) {
          await this.prisma.project.update({
            where: { projectId: cr.wbsElement.project.projectId },
            data: {
              budget: proposal.projectProposedChanges.budget,
              summary: proposal.projectProposedChanges.summary
            }
          });
        }
      })
    );
  }

  private async applyAcceptedAccountCodeBudgets(changeRequests: SeededChangeRequest[]): Promise<void> {
    const latestBudgetByAccountCode = new Map<string, { dateSubmitted: Date; proposedBudget: number }>();

    for (const cr of changeRequests) {
      const { currentReview, accountCodeId, budgetChangeRequest, dateSubmitted } = cr;

      if (!currentReview?.accepted || !accountCodeId || !budgetChangeRequest) continue;

      const current = latestBudgetByAccountCode.get(accountCodeId);
      const { proposedBudget } = budgetChangeRequest;

      if (!current || dateSubmitted >= current.dateSubmitted) {
        latestBudgetByAccountCode.set(accountCodeId, {
          dateSubmitted,
          proposedBudget
        });
      }
    }

    await Promise.all(
      Array.from(latestBudgetByAccountCode.entries()).map(([accountCodeId, { proposedBudget }]) =>
        this.prisma.account_Code.update({
          where: {
            accountCodeId
          },
          data: {
            amount: proposedBudget
          }
        })
      )
    );
  }

  private async resolveFinanceActors(
    financeTeamId: string,
    fallbackSubmitters: SeedCrActor[],
    fallbackReviewers: SeedCrActor[]
  ): Promise<{ submitters: SeedCrActor[]; reviewers: SeedCrActor[] }> {
    const financeTeam = await this.prisma.team.findUnique({
      where: {
        teamId: financeTeamId
      },
      include: {
        members: true,
        leads: true,
        head: true
      }
    });

    if (!financeTeam) {
      return {
        submitters: fallbackSubmitters,
        reviewers: fallbackReviewers
      };
    }

    const reviewers = [...financeTeam.leads, financeTeam.head];
    const submitters = [...financeTeam.members, ...reviewers];

    return {
      submitters: submitters.length > 0 ? submitters : fallbackSubmitters,
      reviewers: reviewers.length > 0 ? reviewers : fallbackReviewers
    };
  }

  async run({
    organization,
    projects,
    workPackagesByProjectId,
    members,
    leadership,
    heads,
    admins,
    appAdmins,
    accountCodes,
    financeTeam,
    cars
  }: ChangeRequestInput): Promise<ChangeRequestOutput> {
    const { organizationId } = organization;

    if (projects.length === 0) {
      throw new Error('ChangeRequestProcess requires at least one project.');
    }

    this.identifierCounter = 1;

    const submitterPool = [...members, ...leadership, ...heads, ...admins, ...appAdmins];
    const reviewerPool = [...leadership, ...heads, ...admins, ...appAdmins];
    const headOrAdminUserIds = new Set([...heads, ...admins, ...appAdmins].map(({ userId }) => userId));

    if (submitterPool.length === 0 || reviewerPool.length === 0) {
      throw new Error('ChangeRequestProcess requires submitters and reviewers.');
    }

    const wbsChangeRequestInputs: Prisma.Change_RequestCreateInput[] = [];
    const { now } = this;

    const [allBullets, allLinks, allWorkPackages] = await Promise.all([
      this.prisma.description_Bullet.findMany({ where: { dateDeleted: null, wbsElementId: { not: null } } }),
      this.prisma.link.findMany({ where: { dateDeleted: null, wbsElementId: { not: null } } }),
      this.prisma.work_Package.findMany({ select: { workPackageId: true, blockedBy: { select: { wbsElementId: true } } } })
    ]);

    const blockedByByWorkPackageId = new Map<string, string[]>(
      allWorkPackages.map((wp) => [wp.workPackageId, wp.blockedBy.map((b) => b.wbsElementId)])
    );

    const bulletsByWbsElementId = new Map<string, { detail: string; descriptionBulletTypeId: string }[]>();
    for (const bullet of allBullets) {
      if (!bullet.wbsElementId) continue;
      const list = bulletsByWbsElementId.get(bullet.wbsElementId) ?? [];
      list.push({ detail: bullet.detail, descriptionBulletTypeId: bullet.descriptionBulletTypeId });
      bulletsByWbsElementId.set(bullet.wbsElementId, list);
    }

    const linksByWbsElementId = new Map<string, { url: string; linkTypeId: string }[]>();
    for (const link of allLinks) {
      if (!link.wbsElementId) continue;
      const list = linksByWbsElementId.get(link.wbsElementId) ?? [];
      list.push({ url: link.url, linkTypeId: link.linkTypeId });
      linksByWbsElementId.set(link.wbsElementId, list);
    }

    for (const { project, timeline } of projects) {
      if (timeline.start.getTime() > now.getTime()) continue;

      const projectWorkPackages = workPackagesByProjectId[project.projectId] ?? [];

      const { leadId: projectLeadId, managerId: projectManagerId } = project.wbsElement;

      const projectParent: SeedCrParent = {
        wbsElementId: project.wbsElementId,
        timeline,
        leadId: projectLeadId ?? undefined,
        managerId: projectManagerId ?? undefined,
        name: project.wbsElement.name,
        status: project.wbsElement.status,
        descriptionBullets: bulletsByWbsElementId.get(project.wbsElementId) ?? [],
        links: linksByWbsElementId.get(project.wbsElementId) ?? [],
        project: { budget: project.budget, summary: project.summary, teamIds: project.teams.map((team) => team.teamId) }
      };

      wbsChangeRequestInputs.push(
        ...buildWbsChangeRequests(
          this.faker,
          projectParent,
          false,
          this.allocateIdentifiers(crCountForProject(this.faker)),
          organizationId,
          submitterPool,
          reviewerPool,
          headOrAdminUserIds,
          now
        )
      );

      for (const { workPackage, timeline: wpTimeline } of projectWorkPackages) {
        if (wpTimeline.start.getTime() > now.getTime()) continue;

        const { leadId: wpLeadId, managerId: wpManagerId } = workPackage.wbsElement;

        const wpParent: SeedCrParent = {
          wbsElementId: workPackage.wbsElement.wbsElementId,
          timeline: wpTimeline,
          leadId: wpLeadId ?? undefined,
          managerId: wpManagerId ?? undefined,
          name: workPackage.wbsElement.name,
          status: workPackage.wbsElement.status,
          descriptionBullets: bulletsByWbsElementId.get(workPackage.wbsElement.wbsElementId) ?? [],
          links: linksByWbsElementId.get(workPackage.wbsElement.wbsElementId) ?? [],
          workPackage: {
            startDate: workPackage.startDate,
            duration: workPackage.duration,
            stage: workPackage.stage,
            blockedByWbsElementIds: blockedByByWorkPackageId.get(workPackage.workPackageId) ?? []
          }
        };

        const workPackageChangeRequestInputs = buildWbsChangeRequests(
          this.faker,
          wpParent,
          true,
          this.allocateIdentifiers(crCountForWorkPackage(this.faker)),
          organizationId,
          submitterPool,
          reviewerPool,
          headOrAdminUserIds,
          now
        );

        const acceptedStageGate = workPackageChangeRequestInputs.find(
          (input) => input.type === CR_Type.STAGE_GATE && seedReviewOf(input)?.accepted === true
        );

        if (acceptedStageGate) {
          if (!acceptedStageGate.dateSubmitted) {
            throw new Error('Accepted stage-gate change request requires a submission date.');
          }

          const dateTimeChecked = new Date(acceptedStageGate.dateSubmitted);
          dateTimeChecked.setMilliseconds(dateTimeChecked.getMilliseconds() - 1);

          await this.prisma.description_Bullet.updateMany({
            where: {
              wbsElementId: workPackage.wbsElement.wbsElementId
            },
            data: {
              userCheckedId: wpLeadId ?? wpManagerId ?? this.faker.helpers.arrayElement(reviewerPool).userId,
              dateTimeChecked
            }
          });
        }

        wbsChangeRequestInputs.push(...workPackageChangeRequestInputs);
      }
    }

    const financeWindow = this.financeWindow(projects.map(({ timeline }) => timeline));

    const { submitters: financeSubmitters, reviewers: financeReviewers } = await this.resolveFinanceActors(
      financeTeam.teamId,
      submitterPool,
      reviewerPool
    );

    const budgetChangeRequestInputs = accountCodes.flatMap((accountCode) =>
      buildAccountCodeChangeRequests(
        this.faker,
        accountCode,
        financeWindow,
        this.allocateIdentifiers(crCountForAccountCode(this.faker)),
        organizationId,
        financeSubmitters,
        financeReviewers,
        headOrAdminUserIds,
        now
      )
    );

    const createdWbsChangeRequests = await this.createChangeRequests(wbsChangeRequestInputs);
    const createdBudgetChangeRequests = await this.createChangeRequests(budgetChangeRequestInputs);

    await this.applyAcceptedWbsChanges(createdWbsChangeRequests);
    await this.applyAcceptedLeadManagerChanges(createdWbsChangeRequests);
    await this.applyAcceptedStandardChanges(createdWbsChangeRequests);
    await this.applyAcceptedAccountCodeBudgets(createdBudgetChangeRequests);

    const changeRequests = [...createdWbsChangeRequests, ...createdBudgetChangeRequests];

    // Guarantee the bootstrap app admin (who Cypress always logs in as) has representative CR
    // activity, regardless of how the random submitter/reviewer assignment landed -- otherwise
    // their "to review" and "approved" home page sections are always empty.
    const [bootstrapAdmin] = appAdmins;
    if (bootstrapAdmin) {
      // no current review means it's waiting for review
      const pendingCrs = changeRequests.filter((cr) => !cr.currentReview);

      // The dev login always selects LOGIN_CAR_NAME after signing in, and the home page's
      // "to review" list is filtered server-side by whichever car is selected -- so at least
      // one guaranteed CR needs to land on that specific car, not just any car, or the section
      // renders empty whenever the random picks below happen to miss it.
      const loginCarId = cars.find(({ car }) => car.wbsElement.name === LOGIN_CAR_NAME)?.car.carId;
      const loginCarPendingCrs = loginCarId ? pendingCrs.filter((cr) => cr.wbsElement?.project?.carId === loginCarId) : [];
      const guaranteedLoginCarCr =
        loginCarPendingCrs.length > 0 ? this.faker.helpers.arrayElement(loginCarPendingCrs) : undefined;

      const remainingPendingCrs = pendingCrs.filter((cr) => cr.crId !== guaranteedLoginCarCr?.crId);
      const remainingCount = Math.min(2, pendingCrs.length) - (guaranteedLoginCarCr ? 1 : 0);
      const toReview = [
        ...(guaranteedLoginCarCr ? [guaranteedLoginCarCr] : []),
        ...this.faker.helpers.arrayElements(remainingPendingCrs, Math.max(0, remainingCount))
      ];
      await Promise.all(
        toReview.map((cr) =>
          this.prisma.change_Request.update({
            where: { crId: cr.crId },
            data: { requestedReviewers: { connect: { userId: bootstrapAdmin.userId } } }
          })
        )
      );

      // Only touch submitterId/dateReviewed on CRs that are already accepted and whose type
      // doesn't derive downstream state from dateReviewed (STAGE_GATE work package duration is
      // computed from it during applyAcceptedWbsChanges above, so it's excluded here).
      // "My Approved Change Requests" is filtered server-side by whichever car is selected in
      // the UI, so this needs to guarantee 3 per car rather than 3 total -- otherwise it only
      // shows up when the (arbitrary) car the CRs happened to land on is the one selected.
      const toReviewIds = new Set(toReview.map((cr) => cr.crId));
      const approvableByCarId = new Map<string, SeededChangeRequest[]>();
      for (const cr of changeRequests) {
        if (cr.currentReview?.accepted !== true || cr.type === CR_Type.STAGE_GATE || toReviewIds.has(cr.crId)) continue;
        const carId = cr.wbsElement?.project?.carId;
        if (!carId) continue;
        const list = approvableByCarId.get(carId) ?? [];
        list.push(cr);
        approvableByCarId.set(carId, list);
      }

      // Anchored to the real clock, not the seed's reference date: getApprovedChangeRequests only
      // returns change requests reviewed within the last five days, so a review dated relative to
      // SEED_REFERENCE_DATE drops straight out of the window and the section renders empty.
      const reviewedAnchor = realNow();

      await Promise.all(
        Array.from(approvableByCarId.values()).flatMap((carCrs) => {
          const toApprove = this.faker.helpers.arrayElements(carCrs, Math.min(3, carCrs.length));
          return toApprove.map(async (cr, index) => {
            await this.prisma.change_Request.update({
              where: { crId: cr.crId },
              data: { submitterId: bootstrapAdmin.userId }
            });

            // the review date lives on the current review now
            if (cr.currentReview) {
              await this.prisma.change_Request_Review.update({
                where: { changeRequestReviewId: cr.currentReview.changeRequestReviewId },
                data: { dateReviewed: new Date(reviewedAnchor.getTime() - (index + 1) * 24 * 60 * 60 * 1000) }
              });
            }
          });
        })
      );

      // Ensure the bootstrap app admin has a non-complete project for each car under both
      // "Projects I'm Leading" (WBS_Element.leadId specifically -- unrelated to team leadership)
      // and "My Team's Projects" (via Team.leads). Both views are filtered by selected car and
      // exclude COMPLETE projects (unless favorited), and CR-driven status changes (just applied
      // above) are only final at this point, so this can't be guaranteed any earlier.
      //
      // A project's status as those views see it is *derived* from its work packages by
      // calculateProjectStatus, not read off WBS_Element.status -- so filtering on the stored
      // column picks projects the API still reports as COMPLETE, and the section renders empty.
      // Filter on the derived value instead. The explicit `orderBy` matters too: without it the
      // row order (and so which project per car gets picked) is arbitrary, which made the pick
      // differ run to run. It orders by WBS number rather than wbsElementId because the latter is
      // a database-generated uuid -- stable within a run, but meaningless across seeds.
      const projectsForGuarantee = await this.prisma.project.findMany({
        where: { wbsElement: { dateDeleted: null } },
        select: {
          wbsElementId: true,
          carId: true,
          teams: { select: { teamId: true } },
          workPackages: { select: { wbsElement: { select: { wbsElementId: true, status: true } } } }
        },
        orderBy: [{ wbsElement: { carNumber: 'asc' } }, { wbsElement: { projectNumber: 'asc' } }]
      });

      // Mirrors calculateProjectStatus: COMPLETE only when there is at least one work package and
      // every one of them is COMPLETE. No work packages at all reads as INACTIVE, which renders.
      const rendersAsComplete = (project: (typeof projectsForGuarantee)[number]) =>
        project.workPackages.length > 0 &&
        project.workPackages.every(({ wbsElement }) => wbsElement.status === WBS_Element_Status.COMPLETE);

      const leadCandidates: typeof projectsForGuarantee = [];
      const carIdsCovered = new Set<string>();

      for (const project of projectsForGuarantee) {
        if (carIdsCovered.has(project.carId) || rendersAsComplete(project)) continue;
        carIdsCovered.add(project.carId);
        leadCandidates.push(project);
      }

      // If every project on LOGIN_CAR_NAME derives as COMPLETE, the loop above skipped that car
      // entirely and the guarantee would silently no-op for the one car the system tests log in
      // against -- reopen a work package on one of its projects so the project derives as ACTIVE.
      if (loginCarId && !carIdsCovered.has(loginCarId)) {
        const fallbackProject = projectsForGuarantee.find((project) => project.carId === loginCarId);
        // Always present when we get here: a project with no work packages doesn't derive as
        // COMPLETE, so it would have been picked by the loop above rather than reaching this.
        const fallbackWorkPackage = fallbackProject?.workPackages[0];

        if (fallbackProject && fallbackWorkPackage) {
          await this.prisma.wBS_Element.update({
            where: { wbsElementId: fallbackWorkPackage.wbsElement.wbsElementId },
            data: { status: WBS_Element_Status.ACTIVE }
          });
          await this.prisma.wBS_Element.update({
            where: { wbsElementId: fallbackProject.wbsElementId },
            data: { status: WBS_Element_Status.ACTIVE }
          });
          leadCandidates.push(fallbackProject);
        }
      }

      await Promise.all([
        ...leadCandidates.map((project) =>
          this.prisma.wBS_Element.update({
            where: { wbsElementId: project.wbsElementId },
            data: { leadId: bootstrapAdmin.userId }
          })
        ),
        ...leadCandidates
          .filter((project) => project.teams.length > 0)
          .map((project) =>
            this.prisma.team.update({
              where: { teamId: project.teams[0].teamId },
              data: { leads: { connect: { userId: bootstrapAdmin.userId } } }
            })
          )
      ]);
    }

    const changeRequestsByWbsElementId = changeRequests.reduce<Record<string, Change_Request[]>>((acc, cr) => {
      if (cr.wbsElementId) {
        acc[cr.wbsElementId] ??= [];
        acc[cr.wbsElementId].push(cr);
      }

      return acc;
    }, {});

    return {
      changeRequests,
      changeRequestsByWbsElementId
    };
  }

  private financeWindow(timelines: DateRange[]): DateRange {
    const starts = timelines.map(({ start }) => start.getTime());
    const ends = timelines.map(({ end }) => end.getTime());

    return {
      start: new Date(Math.min(...starts)),
      end: new Date(Math.max(...ends))
    };
  }
}
