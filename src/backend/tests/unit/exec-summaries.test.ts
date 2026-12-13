/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Car, Organization, Prisma, User } from '@prisma/client';
import ExecSummaryServices from '../../src/services/exec-summaries.services.js';
import { executiveSummaryTransformer } from '../../src/transformers/executive-summary.transformer.js';
import {
  AccessDeniedException,
  DeletedException,
  HttpException,
  InvalidOrganizationException,
  NotFoundException
} from '../../src/utils/errors.utils.js';
import prisma from '../../src/prisma/prisma.js';
import { getTermOfDate } from '../../src/utils/exec-summaries.utils.js';
import {
  getBaseCompetitionDocumentsSummaryQueryArgs,
  getBaseCompetitionPerformanceQueryArgs,
  getBaseExecutiveSummaryQueryArgs,
  getBaseRecruitmentCycleQueryArgs,
  getBaseRecruitmentDivisionCountQueryArgs
} from '../../src/prisma-query-args/executive-summary.query-args.js';
import { getUserQueryArgs } from '../../src/prisma-query-args/user.query-args.js';
import {
  createTestCar,
  createTestOrganization,
  createTestUser,
  createOpsTeamAndMember,
  createTestExecutiveSummary,
  createTestProject,
  createTestWorkPackage,
  createTestTeam,
  createTestTeamType,
  createTestCompetitionPerformance,
  createTestRecruitmentCycle,
  resetUsers
} from '../test-utils.js';
import { DataSource, Term } from 'shared';
import { batmanAppAdmin, member, supermanAdmin, wonderwomanGuest } from '../test-data/users.test-data.js';

// the same fields the service selects when returning a full executive summary
const getExecutiveSummaryDetailQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Executive_SummaryDefaultArgs>()({
    select: {
      ...getBaseExecutiveSummaryQueryArgs().select,
      goals: true,
      winsAndImprovements: true,
      budgetNotes: true,
      recruitmentNotes: true,
      userCreated: getUserQueryArgs(organizationId),
      deletedBy: getUserQueryArgs(organizationId),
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

describe('Executive Summary Tests', () => {
  let orgId: string;
  let organization: Organization;
  let superman: User;
  let car: Car;
  let guestUser: User;

  beforeEach(async () => {
    organization = await createTestOrganization();
    orgId = organization.organizationId;
    superman = await createTestUser(supermanAdmin, orgId);
    car = await createTestCar(orgId, superman.userId);
    guestUser = await createTestUser(wonderwomanGuest, orgId);
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('Edit Executive Summary', () => {
    it('Fails if the user is not an admin and not on the ops team', async () => {
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const nonAdminMember = await createTestUser(member, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editExecutiveSummary(
            nonAdminMember,
            organization,
            'new goals',
            'new wins',
            'new budget notes',
            'new recruitment notes',
            new Date('01/01/2025'),
            new Date('06/01/2025'),
            executiveSummary.executiveSummaryId
          )
      ).rejects.toThrow(new AccessDeniedException('edit an executive summary'));
    });

    it('Fails if the executive summary does not exist', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editExecutiveSummary(
            admin,
            organization,
            'new goals',
            'new wins',
            'new budget notes',
            'new recruitment notes',
            new Date('01/01/2025'),
            new Date('06/01/2025'),
            'nonexistent-id'
          )
      ).rejects.toThrow(new NotFoundException('Executive Summary', 'nonexistent-id'));
    });

    it('Fails if the executive summary has been deleted', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await prisma.executive_Summary.update({
        where: { executiveSummaryId: executiveSummary.executiveSummaryId },
        data: { dateDeleted: new Date(), deletedBy: { connect: { userId: admin.userId } } }
      });

      await expect(
        async () =>
          await ExecSummaryServices.editExecutiveSummary(
            admin,
            organization,
            'new goals',
            'new wins',
            'new budget notes',
            'new recruitment notes',
            new Date('01/01/2025'),
            new Date('06/01/2025'),
            executiveSummary.executiveSummaryId
          )
      ).rejects.toThrow(new DeletedException('Executive Summary', executiveSummary.executiveSummaryId));
    });

    it('Succeeds and edits the executive summary as an admin', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const edited = await ExecSummaryServices.editExecutiveSummary(
        admin,
        organization,
        'new goals',
        'new wins',
        'new budget notes',
        'new recruitment notes',
        new Date('01/01/2025'),
        new Date('06/01/2025'),
        executiveSummary.executiveSummaryId
      );

      expect(edited.goals).toBe('new goals');
      expect(edited.winsAndImprovements).toBe('new wins');
      expect(edited.budgetNotes).toBe('new budget notes');
      expect(edited.recruitmentNotes).toBe('new recruitment notes');
      expect(edited.seasonStartDate).toEqual(new Date('01/01/2025'));
      expect(edited.seasonEndDate).toEqual(new Date('06/01/2025'));
    });

    it('Succeeds and edits the executive summary as an ops team member (non-admin)', async () => {
      const opsMember = await createOpsTeamAndMember(organization);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const edited = await ExecSummaryServices.editExecutiveSummary(
        opsMember,
        organization,
        'new goals',
        'new wins',
        'new budget notes',
        'new recruitment notes',
        new Date('01/01/2025'),
        new Date('06/01/2025'),
        executiveSummary.executiveSummaryId
      );

      expect(edited.goals).toBe('new goals');
    });

    it('Leaves the season dates unchanged when they are not provided', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const edited = await ExecSummaryServices.editExecutiveSummary(
        admin,
        organization,
        'new goals',
        'new wins',
        'new budget notes',
        'new recruitment notes',
        undefined,
        undefined,
        executiveSummary.executiveSummaryId
      );

      expect(edited.goals).toBe('new goals');
      expect(edited.seasonStartDate).toEqual(executiveSummary.seasonStartDate);
      expect(edited.seasonEndDate).toEqual(executiveSummary.seasonEndDate);
    });
    it('Clears a season date when null is passed', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const edited = await ExecSummaryServices.editExecutiveSummary(
        admin,
        organization,
        'new goals',
        'new wins',
        'new budget notes',
        'new recruitment notes',
        null,
        undefined,
        executiveSummary.executiveSummaryId
      );

      expect(edited.seasonStartDate).toBeUndefined();
      expect(edited.seasonEndDate).toEqual(executiveSummary.seasonEndDate);
    });

    it('Fails if only the end date is changed to before the stored start date', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(
        async () =>
          await ExecSummaryServices.editExecutiveSummary(
            admin,
            organization,
            'new goals',
            'new wins',
            'new budget notes',
            'new recruitment notes',
            undefined,
            new Date('01/01/2023'),
            executiveSummary.executiveSummaryId
          )
      ).rejects.toThrow(new HttpException(400, 'Season end date cannot be before season start date'));
    });
    it('Allows an end date before the old start date when the start date is cleared in the same edit', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const edited = await ExecSummaryServices.editExecutiveSummary(
        admin,
        organization,
        'new goals',
        'new wins',
        'new budget notes',
        'new recruitment notes',
        null,
        new Date('01/01/2023'),
        executiveSummary.executiveSummaryId
      );

      expect(edited.seasonStartDate).toBeUndefined();
      expect(edited.seasonEndDate).toEqual(new Date('01/01/2023'));
    });

    it('Fails for a member of an archived ops team', async () => {
      const opsMember = await createOpsTeamAndMember(organization);
      await prisma.team.updateMany({
        where: { organizationId: orgId, operationsTeam: true },
        data: { dateArchived: new Date() }
      });
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(
        async () =>
          await ExecSummaryServices.editExecutiveSummary(
            opsMember,
            organization,
            'new goals',
            'new wins',
            'new budget notes',
            'new recruitment notes',
            undefined,
            undefined,
            executiveSummary.executiveSummaryId
          )
      ).rejects.toThrow(new AccessDeniedException('edit an executive summary'));
    });
  });

  describe('Edit Competition Documents Summary', () => {
    const createDocumentsSummary = (executiveSummaryId: string) =>
      prisma.competition_Documents_Summary.create({
        data: { executiveSummaryId, submittedOnTimeCount: 1, firstSubmissionRejectedCount: 1 }
      });

    it('Fails if the user is not an admin and not on the ops team', async () => {
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);
      const nonAdminMember = await createTestUser(member, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(
            nonAdminMember,
            organization,
            executiveSummary.executiveSummaryId,
            { submittedOnTimeCount: 5 }
          )
      ).rejects.toThrow(new AccessDeniedException('edit a competition documents summary'));
    });

    it('Fails if the executive summary does not exist', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(admin, organization, 'nonexistent-id', {
            submittedOnTimeCount: 5
          })
      ).rejects.toThrow(new NotFoundException('Executive Summary', 'nonexistent-id'));
    });

    it('Fails if the executive summary belongs to a different organization', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'exec-summary-other-org-docs',
          description: 'for invalid org executive summary case',
          applicationLink: '',
          userCreated: { connect: { userId: superman.userId } }
        }
      });
      const otherCar = await createTestCar(otherOrganization.organizationId, superman.userId);
      const executiveSummary = await createTestExecutiveSummary(otherOrganization, otherCar.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(
            admin,
            organization,
            executiveSummary.executiveSummaryId,
            { submittedOnTimeCount: 5 }
          )
      ).rejects.toThrow(new InvalidOrganizationException('Executive Summary'));
    });

    it('Fails if the executive summary has been deleted', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);

      await prisma.executive_Summary.update({
        where: { executiveSummaryId: executiveSummary.executiveSummaryId },
        data: { dateDeleted: new Date(), deletedBy: { connect: { userId: admin.userId } } }
      });

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(
            admin,
            organization,
            executiveSummary.executiveSummaryId,
            { submittedOnTimeCount: 5 }
          )
      ).rejects.toThrow(new DeletedException('Executive Summary', executiveSummary.executiveSummaryId));
    });

    it('Fails if the competition documents summary does not exist', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(
            admin,
            organization,
            executiveSummary.executiveSummaryId,
            { submittedOnTimeCount: 5 }
          )
      ).rejects.toThrow(new NotFoundException('Competition Documents Summary', executiveSummary.executiveSummaryId));
    });

    it('Fails if a count is negative or not an integer', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(
            admin,
            organization,
            executiveSummary.executiveSummaryId,
            { submittedOnTimeCount: -1 }
          )
      ).rejects.toThrow(new HttpException(400, 'Submitted on time count must be a non-negative integer'));

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionDocumentsSummary(
            admin,
            organization,
            executiveSummary.executiveSummaryId,
            { firstSubmissionRejectedCount: 1.5 }
          )
      ).rejects.toThrow(new HttpException(400, 'First submission rejected count must be a non-negative integer'));
    });

    it('Succeeds and edits the competition documents summary as an admin', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);
      const dateSynced = new Date('01/01/2025');

      const edited = await ExecSummaryServices.editCompetitionDocumentsSummary(
        admin,
        organization,
        executiveSummary.executiveSummaryId,
        { submittedOnTimeCount: 8, firstSubmissionRejectedCount: 2, source: DataSource.AUTO, dateSynced }
      );

      expect(edited.executiveSummaryId).toBe(executiveSummary.executiveSummaryId);
      expect(edited.submittedOnTimeCount).toBe(8);
      expect(edited.firstSubmissionRejectedCount).toBe(2);
      expect(edited.source).toBe(DataSource.AUTO);
      expect(edited.dateSynced).toEqual(dateSynced);
    });

    it('Leaves omitted fields unchanged', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editCompetitionDocumentsSummary(
        admin,
        organization,
        executiveSummary.executiveSummaryId,
        { submittedOnTimeCount: 8 }
      );

      expect(edited.submittedOnTimeCount).toBe(8);
      expect(edited.firstSubmissionRejectedCount).toBe(1);
      expect(edited.source).toBe(DataSource.MANUAL);
    });

    it('Clears nullable fields when null is passed', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editCompetitionDocumentsSummary(
        admin,
        organization,
        executiveSummary.executiveSummaryId,
        { submittedOnTimeCount: null, dateSynced: null }
      );

      expect(edited.submittedOnTimeCount).toBeUndefined();
      expect(edited.firstSubmissionRejectedCount).toBe(1);
      expect(edited.dateSynced).toBeUndefined();
    });

    it('Succeeds and edits the competition documents summary as an ops team member (non-admin)', async () => {
      const opsMember = await createOpsTeamAndMember(organization);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createDocumentsSummary(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editCompetitionDocumentsSummary(
        opsMember,
        organization,
        executiveSummary.executiveSummaryId,
        { submittedOnTimeCount: 9 }
      );

      expect(edited.submittedOnTimeCount).toBe(9);
    });
  });

  describe('Get single executive summary', () => {
    it('successful get single exec summary', async () => {
      const createdSummary = await prisma.executive_Summary.create({
        data: {
          carId: car.carId,
          userCreatedId: superman.userId
        },
        ...getExecutiveSummaryDetailQueryArgs(organization.organizationId)
      });

      const summary = await ExecSummaryServices.getSingleExecutiveSummary(
        organization,
        createdSummary.executiveSummaryId,
        superman
      );
      expect(summary).toStrictEqual(executiveSummaryTransformer(createdSummary));
    });

    it('invalid id get single exec summary', async () => {
      await expect(async () =>
        ExecSummaryServices.getSingleExecutiveSummary(organization, 'badid', superman)
      ).rejects.toThrow(new NotFoundException('Executive Summary', 'badid'));
    });
  });

  describe('get all executive summaries', () => {
    it('successful get all exec summaries', async () => {
      const createdSummary1 = await prisma.executive_Summary.create({
        data: {
          carId: car.carId,
          userCreatedId: superman.userId
        },
        ...getExecutiveSummaryDetailQueryArgs(organization.organizationId)
      });

      const car2 = await createTestCar(organization.organizationId, superman.userId, 1);

      const createdSummary2 = await prisma.executive_Summary.create({
        data: {
          carId: car2.carId,
          userCreatedId: superman.userId
        },
        ...getExecutiveSummaryDetailQueryArgs(organization.organizationId)
      });

      const summaries = await ExecSummaryServices.getAllExecutiveSummaries(organization, superman);
      expect(summaries).toHaveLength(2);
      expect(summaries).toContainEqual(executiveSummaryTransformer(createdSummary1));
      expect(summaries).toContainEqual(executiveSummaryTransformer(createdSummary2));
    });

    it('invalid guest tries to get all exec summaries', async () => {
      await expect(async () => ExecSummaryServices.getAllExecutiveSummaries(organization, guestUser)).rejects.toThrow(
        new AccessDeniedException('Only members can view executive summaries')
      );
    });
  });

  describe('Get vehicle development summary', () => {
    let teamTypeId: string;

    beforeEach(async () => {
      ({ teamTypeId } = await createTestTeamType('aTeam', orgId));
    });

    it('fails if the viewer is a guest', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(async () =>
        ExecSummaryServices.getVehicleDevelopmentSummary(organization, summary.executiveSummaryId, guestUser)
      ).rejects.toThrow(new AccessDeniedException('Only members can view executive summaries'));
    });

    it('fails if the executive summary does not exist', async () => {
      await expect(async () =>
        ExecSummaryServices.getVehicleDevelopmentSummary(organization, 'badid', superman)
      ).rejects.toThrow(new NotFoundException('Executive Summary', 'badid'));
    });

    it('fails if the executive summary was deleted', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: summary.executiveSummaryId },
        data: { dateDeleted: new Date() }
      });

      await expect(async () =>
        ExecSummaryServices.getVehicleDevelopmentSummary(organization, summary.executiveSummaryId, superman)
      ).rejects.toThrow(new DeletedException('Executive Summary', summary.executiveSummaryId));
    });

    it('returns projects within the season with their team and dates', async () => {
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);

      const result = await ExecSummaryServices.getVehicleDevelopmentSummary(
        organization,
        summary.executiveSummaryId,
        superman
      );

      expect(result.executiveSummaryId).toBe(summary.executiveSummaryId);
      expect(result.projects).toHaveLength(1);
      expect(result.projects[0].wbsElementId).toBe(project.wbsElementId);
      expect(result.projects[0].teams.map((t) => t.teamId)).toEqual([team.teamId]);
      expect(result.projects[0].startDate).toEqual(new Date('2024-01-01'));
      expect(result.projects[0].plannedEndDate).toEqual(new Date('2024-01-29'));
    });

    it('excludes projects outside the season, deleted projects, and other cars', async () => {
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: summary.executiveSummaryId },
        data: { seasonStartDate: new Date('2025-01-01'), seasonEndDate: new Date('2025-06-01') }
      });

      // work package from createTestWorkPackage runs Jan 2024, before the 2025 season
      const outOfSeason = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, outOfSeason.projectId, 0, 1, 1);

      const inSeason = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 2);
      await prisma.work_Package.create({
        data: {
          wbsElement: {
            create: {
              carNumber: 0,
              projectNumber: 2,
              workPackageNumber: 1,
              name: 'In season WP',
              leadId: superman.userId,
              managerId: superman.userId,
              organizationId: orgId
            }
          },
          project: { connect: { projectId: inSeason.projectId } },
          startDate: new Date('2025-02-01'),
          duration: 4,
          orderInProject: 1
        }
      });

      const deletedProject = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 3, new Date());
      await prisma.work_Package.create({
        data: {
          wbsElement: {
            create: {
              carNumber: 0,
              projectNumber: 3,
              workPackageNumber: 1,
              name: 'Deleted project WP',
              leadId: superman.userId,
              managerId: superman.userId,
              organizationId: orgId
            }
          },
          project: { connect: { projectId: deletedProject.projectId } },
          startDate: new Date('2025-02-01'),
          duration: 4,
          orderInProject: 1
        }
      });

      const result = await ExecSummaryServices.getVehicleDevelopmentSummary(
        organization,
        summary.executiveSummaryId,
        superman
      );

      expect(result.projects).toHaveLength(1);
      expect(result.projects[0].wbsElementId).toBe(inSeason.wbsElementId);
    });

    it('fails if the team does not exist', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await expect(async () =>
        ExecSummaryServices.getVehicleDevelopmentSummary(organization, summary.executiveSummaryId, superman, 'badid')
      ).rejects.toThrow(new NotFoundException('Team', 'badid'));
    });

    it('filters by team when a team id is provided', async () => {
      const team1 = await createTestTeam(superman.userId, teamTypeId, orgId);
      const team2 = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const project1 = await createTestProject(superman, orgId, team1.teamId, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, project1.projectId, 0, 1, 1);
      const project2 = await createTestProject(superman, orgId, team2.teamId, car.carId, 0, 2);
      await createTestWorkPackage(superman, orgId, project2.projectId, 0, 2, 1);

      const all = await ExecSummaryServices.getVehicleDevelopmentSummary(organization, summary.executiveSummaryId, superman);
      expect(all.projects).toHaveLength(2);

      const filtered = await ExecSummaryServices.getVehicleDevelopmentSummary(
        organization,
        summary.executiveSummaryId,
        superman,
        team1.teamId
      );
      expect(filtered.projects).toHaveLength(1);
      expect(filtered.projects[0].wbsElementId).toBe(project1.wbsElementId);
      expect(filtered.projects[0].teams.map((t) => t.teamId)).toContain(team1.teamId);
    });
  });

  describe('Get budget summary', () => {
    it('fails if the viewer is a guest', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(async () =>
        ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, guestUser)
      ).rejects.toThrow(new AccessDeniedException('Only members can view executive summaries'));
    });

    it('fails if the executive summary does not exist', async () => {
      await expect(async () => ExecSummaryServices.getBudgetSummary(organization, 'badid', superman)).rejects.toThrow(
        new NotFoundException('Executive Summary', 'badid')
      );
    });

    it('fails if the executive summary was deleted', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: summary.executiveSummaryId },
        data: { dateDeleted: new Date() }
      });

      await expect(async () =>
        ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman)
      ).rejects.toThrow(new DeletedException('Executive Summary', summary.executiveSummaryId));
    });

    const getDivisionValue = (result: Awaited<ReturnType<typeof ExecSummaryServices.getBudgetSummary>>, label: string) =>
      result.budgetByDivision.values.find((v) => v.label === label)?.value;

    it('returns the budget totaled by division for the car', async () => {
      const { teamTypeId } = await createTestTeamType('aTeam', orgId);
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.executiveSummaryId).toBe(summary.executiveSummaryId);
      expect(getDivisionValue(result, 'aTeam')).toBe(project.budget);
      expect(getDivisionValue(result, 'Unassigned')).toBeUndefined();
    });

    it('excludes projects whose work is outside the season', async () => {
      const { teamTypeId } = await createTestTeamType('aTeam', orgId);
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: summary.executiveSummaryId },
        data: { seasonStartDate: new Date('2025-01-01'), seasonEndDate: new Date('2025-06-01') }
      });
      const project = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(getDivisionValue(result, 'aTeam')).toBe(0);
    });

    it('does not double count a project on multiple teams in the same division', async () => {
      const { teamTypeId } = await createTestTeamType('aTeam', orgId);
      const team1 = await createTestTeam(superman.userId, teamTypeId, orgId);
      const team2 = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, team1.teamId, car.carId, 0, 1);
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: { teams: { connect: { teamId: team2.teamId } } }
      });
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(getDivisionValue(result, 'aTeam')).toBe(project.budget);
    });

    it('splits a project budget evenly across the divisions of its teams', async () => {
      const { teamTypeId: mechId } = await createTestTeamType('Mechanical', orgId);
      const { teamTypeId: elecId } = await createTestTeamType('Electrical', orgId);
      const mechTeam = await createTestTeam(superman.userId, mechId, orgId);
      const elecTeam = await createTestTeam(superman.userId, elecId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, mechTeam.teamId, car.carId, 0, 1);
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: { teams: { connect: { teamId: elecTeam.teamId } } }
      });
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(getDivisionValue(result, 'Mechanical')).toBe(project.budget / 2);
      expect(getDivisionValue(result, 'Electrical')).toBe(project.budget / 2);
    });

    it('reports projects without an active team as unassigned', async () => {
      const { teamTypeId } = await createTestTeamType('aTeam', orgId);
      const archivedTeam = await createTestTeam(superman.userId, teamTypeId, orgId);
      await prisma.team.update({ where: { teamId: archivedTeam.teamId }, data: { dateArchived: new Date() } });
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const noTeamProject = await createTestProject(superman, orgId, undefined, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, noTeamProject.projectId, 0, 1, 1);
      const archivedTeamProject = await createTestProject(superman, orgId, archivedTeam.teamId, car.carId, 0, 2);
      await createTestWorkPackage(superman, orgId, archivedTeamProject.projectId, 0, 2, 1);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(getDivisionValue(result, 'aTeam')).toBe(0);
      expect(getDivisionValue(result, 'Unassigned')).toBe(noTeamProject.budget + archivedTeamProject.budget);
    });

    // records a reimbursed product (cost in cents) charged to the given wbs element
    const addReimbursedSpend = async (wbsElementId: string, costInCents: number) => {
      const [vendor, indexCode, accountCode] = await Promise.all([
        prisma.vendor.create({
          data: { name: `vendor-${Math.random()}`, organizationId: orgId, addedByUserId: superman.userId }
        }),
        prisma.index_Code.create({
          data: { name: 'idx', code: '1', userCreatedId: superman.userId, organizationId: orgId }
        }),
        prisma.account_Code.create({
          data: { name: `acct-${Math.random()}`, code: 1, allowed: true, organizationId: orgId }
        })
      ]);
      const request = await prisma.reimbursement_Request.create({
        data: {
          identifier: Math.floor(Math.random() * 1_000_000),
          recipientId: superman.userId,
          vendorId: vendor.vendorId,
          indexCodeId: indexCode.indexCodeId,
          accountCodeId: accountCode.accountCodeId,
          organizationId: orgId,
          totalCost: costInCents,
          reimbursementStatuses: { create: { type: 'REIMBURSED', userId: superman.userId } }
        }
      });
      const reason = await prisma.reimbursement_Product_Reason.create({ data: { wbsElementId } });
      await prisma.reimbursement_Product.create({
        data: {
          cost: costInCents,
          reimbursementProductReasonId: reason.reimbursementProductReasonId,
          reimbursementRequestId: request.reimbursementRequestId
        }
      });
    };

    it('counts spending charged to a work package toward its project and division', async () => {
      const { teamTypeId } = await createTestTeamType('aTeam', orgId);
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 1);
      const workPackage = await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);
      await addReimbursedSpend(project.wbsElementId, 10000);
      await addReimbursedSpend(workPackage.wbsElementId, 25000);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.totalSpent).toBe(350);
      expect(result.mostExpensiveDivision).toEqual({ id: expect.any(String), label: 'aTeam', amount: 350 });
    });

    it('includes unassigned spending in the totals and highlights', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, undefined, car.carId, 0, 1);
      await prisma.project.update({ where: { projectId: project.projectId }, data: { budget: 0 } });
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);
      await addReimbursedSpend(project.wbsElementId, 50000);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(getDivisionValue(result, 'Unassigned')).toBe(0);
      expect(result.totalSpent).toBe(500);
      expect(result.totalBudget).toBe(0);
      expect(result.mostExpensiveDivision).toEqual({ id: expect.any(String), label: 'Unassigned', amount: 500 });
      expect(result.mostOverbudgetDivision).toEqual({ id: expect.any(String), label: 'Unassigned', amount: 500 });
      expect(result.mostOverbudgetProject?.amount).toBe(500);
    });

    it('does not flag a division as overbudget because of rounding when a project is split three ways', async () => {
      const teams = await Promise.all(
        ['A', 'B', 'C'].map(async (name) => {
          const { teamTypeId } = await createTestTeamType(name, orgId);
          return createTestTeam(superman.userId, teamTypeId, orgId);
        })
      );
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, teams[0].teamId, car.carId, 0, 1);
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: { budget: 100, teams: { connect: teams.slice(1).map((t) => ({ teamId: t.teamId })) } }
      });
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);
      await addReimbursedSpend(project.wbsElementId, 10000);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.mostOverbudgetDivision).toBeUndefined();
      expect(result.mostOverbudgetProject).toBeUndefined();
      expect(result.totalSpent).toBe(100);
    });

    it('returns totals and no highlights when nothing has been spent', async () => {
      const { teamTypeId } = await createTestTeamType('aTeam', orgId);
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createTestProject(superman, orgId, team.teamId, car.carId, 0, 1);
      await createTestWorkPackage(superman, orgId, project.projectId, 0, 1, 1);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.totalBudget).toBe(project.budget);
      expect(result.totalSpent).toBe(0);
      expect(result.mostExpensiveDivision).toBeUndefined();
      expect(result.mostOverbudgetDivision).toBeUndefined();
      expect(result.mostOverbudgetProject).toBeUndefined();
      expect(result.mostOverbudgetProjects).toEqual([]);
      expect(result.mostExpensiveProjects).toEqual([]);
      expect(result.mostOverbudgetDivisions).toEqual([]);
      expect(result.mostExpensiveDivisions).toEqual([]);
    });

    // creates an in-season project (car 0) with the given budget and reimbursed spending (in dollars)
    const createSpendingProject = async (
      teamId: string | undefined,
      projectNumber: number,
      budget: number,
      spentDollars: number
    ) => {
      const project = await createTestProject(superman, orgId, teamId, car.carId, 0, projectNumber);
      await prisma.project.update({ where: { projectId: project.projectId }, data: { budget } });
      await createTestWorkPackage(superman, orgId, project.projectId, 0, projectNumber, 1);
      if (spentDollars > 0) await addReimbursedSpend(project.wbsElementId, spentDollars * 100);
      return project;
    };

    // test teams are all created with the same name, so give each one a distinct name to tell them apart
    const createNamedTeam = async (teamName: string, teamTypeId: string) => {
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      return prisma.team.update({ where: { teamId: team.teamId }, data: { teamName } });
    };

    it('ranks the top 4 overbudget and most expensive projects in descending order', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createSpendingProject(undefined, 1, 0, 100); // 100 over, 100 spent
      await createSpendingProject(undefined, 2, 1000, 1500); // 500 over, 1500 spent
      await createSpendingProject(undefined, 3, 0, 300); // 300 over, 300 spent
      await createSpendingProject(undefined, 4, 0, 200); // 200 over, 200 spent
      await createSpendingProject(undefined, 5, 0, 400); // 400 over, 400 spent
      await createSpendingProject(undefined, 6, 2000, 1000); // under budget, 1000 spent

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.mostOverbudgetProjects).toEqual([
        { id: expect.any(String), label: '0.2.0 - Genesis', amount: 500 },
        { id: expect.any(String), label: '0.5.0 - Genesis', amount: 400 },
        { id: expect.any(String), label: '0.3.0 - Genesis', amount: 300 },
        { id: expect.any(String), label: '0.4.0 - Genesis', amount: 200 }
      ]);
      expect(result.mostExpensiveProjects).toEqual([
        { id: expect.any(String), label: '0.2.0 - Genesis', amount: 1500 },
        { id: expect.any(String), label: '0.6.0 - Genesis', amount: 1000 },
        { id: expect.any(String), label: '0.5.0 - Genesis', amount: 400 },
        { id: expect.any(String), label: '0.3.0 - Genesis', amount: 300 }
      ]);
      expect(result.mostOverbudgetProject).toEqual({ id: expect.any(String), label: '0.2.0 - Genesis', amount: 500 });
    });

    it('returns no overbudget projects when every project is within budget', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createSpendingProject(undefined, 1, 1000, 100);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.mostOverbudgetProjects).toEqual([]);
      expect(result.mostExpensiveProjects).toEqual([{ id: expect.any(String), label: '0.1.0 - Genesis', amount: 100 }]);
      expect(result.mostOverbudgetProject).toBeUndefined();
    });

    it('ranks the top 4 overbudget and most expensive team types when not filtered by team type', async () => {
      const spending: [string, number][] = [
        ['Aero', 100],
        ['Brakes', 500],
        ['Chassis', 300],
        ['Drivetrain', 200],
        ['Electrical', 400]
      ];
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      for (const [idx, [name, spent]] of spending.entries()) {
        const { teamTypeId } = await createTestTeamType(name, orgId);
        const team = await createTestTeam(superman.userId, teamTypeId, orgId);
        await createSpendingProject(team.teamId, idx + 1, 250, spent);
      }

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman);

      expect(result.mostExpensiveDivisions).toEqual([
        { id: expect.any(String), label: 'Brakes', amount: 500 },
        { id: expect.any(String), label: 'Electrical', amount: 400 },
        { id: expect.any(String), label: 'Chassis', amount: 300 },
        { id: expect.any(String), label: 'Drivetrain', amount: 200 }
      ]);
      expect(result.mostOverbudgetDivisions).toEqual([
        { id: expect.any(String), label: 'Brakes', amount: 250 },
        { id: expect.any(String), label: 'Electrical', amount: 150 },
        { id: expect.any(String), label: 'Chassis', amount: 50 }
      ]);
      expect(result.mostExpensiveDivision).toEqual({ id: expect.any(String), label: 'Brakes', amount: 500 });
      expect(result.mostOverbudgetDivision).toEqual({ id: expect.any(String), label: 'Brakes', amount: 250 });
      expect(result.overbudgetDivisions).toEqual(result.mostOverbudgetDivisions);
    });

    it("ranks a team type's teams instead of team types when filtered by team type", async () => {
      const { teamTypeId: mechId } = await createTestTeamType('Mechanical', orgId);
      const { teamTypeId: elecId } = await createTestTeamType('Electrical', orgId);
      const chassis = await createNamedTeam('Chassis', mechId);
      const suspension = await createNamedTeam('Suspension', mechId);
      const brakes = await createNamedTeam('Brakes', mechId);
      const battery = await createNamedTeam('Battery', elecId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createSpendingProject(chassis.teamId, 1, 0, 300);
      await createSpendingProject(suspension.teamId, 2, 0, 100);
      await createSpendingProject(brakes.teamId, 3, 1000, 200);
      await createSpendingProject(battery.teamId, 4, 0, 900);

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman, mechId);

      expect(result.mostExpensiveDivisions).toEqual([
        { id: expect.any(String), label: 'Chassis', amount: 300 },
        { id: expect.any(String), label: 'Brakes', amount: 200 },
        { id: expect.any(String), label: 'Suspension', amount: 100 }
      ]);
      expect(result.mostOverbudgetDivisions).toEqual([
        { id: expect.any(String), label: 'Chassis', amount: 300 },
        { id: expect.any(String), label: 'Suspension', amount: 100 }
      ]);
      // projects without a team of the filtered type are left out entirely
      expect(result.mostOverbudgetProjects).toEqual([
        { id: expect.any(String), label: '0.1.0 - Genesis', amount: 300 },
        { id: expect.any(String), label: '0.2.0 - Genesis', amount: 100 }
      ]);
    });

    it("counts a project on teams in two types only once, at the filtered type's share, when filtered by team type", async () => {
      const { teamTypeId: mechId } = await createTestTeamType('Mechanical', orgId);
      const { teamTypeId: elecId } = await createTestTeamType('Electrical', orgId);
      const chassis = await createNamedTeam('Chassis', mechId);
      const suspension = await createNamedTeam('Suspension', mechId);
      const battery = await createNamedTeam('Battery', elecId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const project = await createSpendingProject(chassis.teamId, 1, 0, 1000);
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: { teams: { connect: [{ teamId: suspension.teamId }, { teamId: battery.teamId }] } }
      });

      const result = await ExecSummaryServices.getBudgetSummary(organization, summary.executiveSummaryId, superman, mechId);

      expect(result.mostExpensiveDivisions).toEqual([
        { id: expect.any(String), label: 'Chassis', amount: 250 },
        { id: expect.any(String), label: 'Suspension', amount: 250 }
      ]);

      expect(result.mostExpensiveProjects).toEqual([{ id: expect.any(String), label: '0.1.0 - Genesis', amount: 250 }]);
      expect(result.mostOverbudgetProjects).toEqual([{ id: expect.any(String), label: '0.1.0 - Genesis', amount: 250 }]);
      expect(result.totalSpent).toBe(500);
    });
  });

  describe('Get membership summary', () => {
    const createMeeting = async (teamId: string, attendeeIds: string[], openedAt: Date) =>
      prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId,
          userCreatedId: superman.userId,
          openedAt,
          slackChannelId: 'channel',
          slackMessageTimestamp: `${openedAt.getTime()}`,
          attendees: { connect: attendeeIds.map((userId) => ({ userId })) }
        }
      });

    it('fails if the viewer is a guest', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(async () =>
        ExecSummaryServices.getMembershipSummary(organization, summary.executiveSummaryId, guestUser)
      ).rejects.toThrow(new AccessDeniedException('Only members can view executive summaries'));
    });

    it('fails if the executive summary does not exist', async () => {
      await expect(async () => ExecSummaryServices.getMembershipSummary(organization, 'badid', superman)).rejects.toThrow(
        new NotFoundException('Executive Summary', 'badid')
      );
    });

    it('fails if the executive summary was deleted', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: summary.executiveSummaryId },
        data: { dateDeleted: new Date() }
      });

      await expect(async () =>
        ExecSummaryServices.getMembershipSummary(organization, summary.executiveSummaryId, superman)
      ).rejects.toThrow(new DeletedException('Executive Summary', summary.executiveSummaryId));
    });

    it('fails if the team type does not exist', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      await expect(async () =>
        ExecSummaryServices.getMembershipSummary(organization, summary.executiveSummaryId, superman, 'badid')
      ).rejects.toThrow(new NotFoundException('Team Type', 'badid'));
    });

    it('fails if the team type belongs to a different organization', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const otherOrg = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'membership-summary-other-org',
          description: 'for invalid org team type case',
          applicationLink: '',
          userCreated: { connect: { userId: superman.userId } }
        }
      });
      const { teamTypeId } = await createTestTeamType('other', otherOrg.organizationId);

      await expect(async () =>
        ExecSummaryServices.getMembershipSummary(organization, summary.executiveSummaryId, superman, teamTypeId)
      ).rejects.toThrow(new InvalidOrganizationException('Team Type'));
    });

    it('returns undefined metrics when nothing has been entered', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(summary.executiveSummaryId, Term.FALL);

      const result = await ExecSummaryServices.getMembershipSummary(organization, summary.executiveSummaryId, superman);

      expect(result).toEqual({ executiveSummaryId: summary.executiveSummaryId });
      expect(result.signUps).toBeUndefined();
      expect(result.activeNewMembers).toBeUndefined();
      expect(result.retainedMembers).toBeUndefined();
    });

    it('sums event metrics and takes the latest term for headcount metrics', async () => {
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const fall = await createTestRecruitmentCycle(summary.executiveSummaryId, Term.FALL);
      const spring = await createTestRecruitmentCycle(summary.executiveSummaryId, Term.SPRING);
      await prisma.recruitment_Cycle.update({
        where: { recruitmentCycleId: fall.recruitmentCycleId },
        data: { eventsHeld: 3, signUps: 100, onboarded: 60, activeMembers: 50, activeNewMembers: 30, retainedMembers: 20 }
      });
      await prisma.recruitment_Cycle.update({
        where: { recruitmentCycleId: spring.recruitmentCycleId },
        data: { eventsHeld: 1, signUps: 10, activeMembers: 5 }
      });

      const result = await ExecSummaryServices.getMembershipSummary(organization, summary.executiveSummaryId, superman);

      expect(result).toEqual({
        executiveSummaryId: summary.executiveSummaryId,
        eventsHeld: 4,
        signUps: 110,
        onboarded: 60,
        activeMembers: 5,
        activeNewMembers: 30,
        retainedMembers: 20
      });
    });

    it('returns average attendees, retained members and subteam active members for a team type', async () => {
      const { teamTypeId } = await createTestTeamType('Software', orgId);
      const { teamTypeId: otherTypeId } = await createTestTeamType('Electrical', orgId);
      const lead = await createTestUser(member, orgId);
      const team = await createTestTeam(superman.userId, teamTypeId, orgId);
      const otherTeam = await createTestTeam(superman.userId, otherTypeId, orgId);
      const archivedTeam = await createTestTeam(superman.userId, teamTypeId, orgId);
      await prisma.team.update({ where: { teamId: archivedTeam.teamId }, data: { dateArchived: new Date() } });
      await prisma.team.update({
        where: { teamId: team.teamId },
        data: {
          teamName: 'Product',
          members: { connect: [{ userId: superman.userId }, { userId: guestUser.userId }] },
          leads: { connect: [{ userId: lead.userId }] }
        }
      });

      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: summary.executiveSummaryId },
        data: { seasonStartDate: new Date('2025-09-01'), seasonEndDate: new Date('2025-12-31') }
      });
      const fall = await createTestRecruitmentCycle(summary.executiveSummaryId, Term.FALL);
      await prisma.recruitment_Division_Count.createMany({
        data: [
          { recruitmentCycleId: fall.recruitmentCycleId, teamTypeId, retainedMembers: 7 },
          { recruitmentCycleId: fall.recruitmentCycleId, teamTypeId: otherTypeId, retainedMembers: 99 }
        ]
      });

      await createMeeting(team.teamId, [superman.userId, guestUser.userId], new Date('2025-09-10'));
      await createMeeting(team.teamId, [superman.userId], new Date('2025-09-17'));
      // a meeting later in the day on the inclusive season end date still counts
      await createMeeting(team.teamId, [superman.userId, guestUser.userId], new Date('2025-12-31T15:00:00Z'));
      // out of season and other team type meetings are ignored
      await createMeeting(team.teamId, [superman.userId, guestUser.userId], new Date('2024-09-10'));
      await createMeeting(otherTeam.teamId, [superman.userId, guestUser.userId], new Date('2025-09-10'));

      const result = await ExecSummaryServices.getMembershipSummary(
        organization,
        summary.executiveSummaryId,
        superman,
        teamTypeId
      );

      expect(result.teamTypeId).toBe(teamTypeId);
      expect(result.averageAttendees).toBe(1.7);
      expect(result.retainedMembers).toBe(7);
      expect(result.subteams).toEqual([{ teamName: 'Product', activeMembers: 3 }]);
      expect(result.signUps).toBeUndefined();
    });

    it('leaves team type metrics undefined when there are no meetings or retained counts', async () => {
      const { teamTypeId } = await createTestTeamType('Software', orgId);
      const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);

      const result = await ExecSummaryServices.getMembershipSummary(
        organization,
        summary.executiveSummaryId,
        superman,
        teamTypeId
      );

      expect(result.averageAttendees).toBeUndefined();
      expect(result.retainedMembers).toBeUndefined();
      expect(result.subteams).toEqual([]);
    });
  });

  describe('Edit Competition Performance', () => {
    it('Fails if the user is not an admin and not on the ops team', async () => {
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const competitionPerformance = await createTestCompetitionPerformance(executiveSummary.executiveSummaryId);
      const nonAdminMember = await createTestUser(member, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionPerformance(
            nonAdminMember,
            organization,
            1,
            500,
            600,
            'Acceleration',
            'Skidpad',
            'Autocross',
            'Endurance',
            4,
            50,
            20,
            22,
            95,
            competitionPerformance.competitionPerformanceId
          )
      ).rejects.toThrow(new AccessDeniedException('edit a competition performance'));
    });

    it('Fails if the competition performance does not exist', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionPerformance(
            admin,
            organization,
            1,
            500,
            600,
            'Acceleration',
            'Skidpad',
            'Autocross',
            'Endurance',
            4,
            50,
            20,
            22,
            95,
            'nonexistent-id'
          )
      ).rejects.toThrow(new NotFoundException('Competition Performance', 'nonexistent-id'));
    });

    it('Fails if the competition performance belongs to a different organization', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);

      // createTestOrganization() always uses the same googleAuthId, so it can't be called a second
      // time in this test (the outer beforeEach already called it once). The organization/car/exec
      // summary FKs just need a valid existing userId, with no requirement that the user actually
      // hold a role in that specific organization, so reuse the already-created superman user
      // (no new User row is created at all, so there's nothing to collide).
      const dummyOrganization = await prisma.organization.create({
        data: {
          name: 'Dummy Org',
          slug: 'dummy-org',
          description: 'Dummy org for cross-organization test',
          applicationLink: '',
          userCreated: { connect: { userId: superman.userId } }
        }
      });
      const dummyOrgCar = await createTestCar(dummyOrganization.organizationId, superman.userId);
      const otherOrgExecutiveSummary = await createTestExecutiveSummary(
        dummyOrganization,
        dummyOrgCar.carId,
        superman.userId
      );
      const otherOrgCompetitionPerformance = await createTestCompetitionPerformance(
        otherOrgExecutiveSummary.executiveSummaryId
      );

      await expect(
        async () =>
          await ExecSummaryServices.editCompetitionPerformance(
            admin,
            organization,
            1,
            500,
            600,
            'Acceleration',
            'Skidpad',
            'Autocross',
            'Endurance',
            4,
            50,
            20,
            22,
            95,
            otherOrgCompetitionPerformance.competitionPerformanceId
          )
      ).rejects.toThrow(new InvalidOrganizationException('Competition Performance'));
    });

    it('Succeeds and edits the competition performance as an admin', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const competitionPerformance = await createTestCompetitionPerformance(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editCompetitionPerformance(
        admin,
        organization,
        1,
        500,
        600,
        'Acceleration',
        'Skidpad',
        'Autocross',
        'Endurance',
        4,
        50,
        20,
        22,
        95,
        competitionPerformance.competitionPerformanceId
      );

      expect(edited.finalPlace).toBe(1);
      expect(edited.totalPointsEarned).toBe(500);
      expect(edited.maxPoints).toBe(600);
      expect(edited.bestStaticEvent).toBe('Acceleration');
      expect(edited.worstStaticEvent).toBe('Skidpad');
      expect(edited.bestDynamicEvent).toBe('Autocross');
      expect(edited.worstDynamicEvent).toBe('Endurance');
      expect(edited.accelerationTopTimeSeconds).toBe(4);
      expect(edited.autocrossTopTimeSeconds).toBe(50);
      expect(edited.enduranceLapsCompleted).toBe(20);
      expect(edited.maxLaps).toBe(22);
      expect(edited.enduranceAvgLapTimeSeconds).toBe(95);
    });

    it('Succeeds and edits the competition performance as an ops team member', async () => {
      const opsMember = await createOpsTeamAndMember(organization);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const competitionPerformance = await createTestCompetitionPerformance(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editCompetitionPerformance(
        opsMember,
        organization,
        1,
        500,
        600,
        'Acceleration',
        'Skidpad',
        'Autocross',
        'Endurance',
        4,
        50,
        20,
        22,
        95,
        competitionPerformance.competitionPerformanceId
      );

      expect(edited.finalPlace).toBe(1);
    });
    it('Succeeds clearing optional fields by passing null', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const competitionPerformance = await createTestCompetitionPerformance(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editCompetitionPerformance(
        admin,
        organization,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        competitionPerformance.competitionPerformanceId
      );

      expect(edited.finalPlace).toBeUndefined();
      expect(edited.totalPointsEarned).toBeUndefined();
    });

    it('Leaves fields that are not provided unchanged', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const competitionPerformance = await createTestCompetitionPerformance(executiveSummary.executiveSummaryId);
      await prisma.competition_Performance.update({
        where: { competitionPerformanceId: competitionPerformance.competitionPerformanceId },
        data: { finalPlace: 3, maxPoints: 1000 }
      });

      const edited = await ExecSummaryServices.editCompetitionPerformance(
        admin,
        organization,
        undefined,
        500,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        competitionPerformance.competitionPerformanceId
      );

      expect(edited.totalPointsEarned).toBe(500);
      expect(edited.finalPlace).toBe(3);
      expect(edited.maxPoints).toBe(1000);
    });
  });

  describe('Edit Recruitment Cycle', () => {
    it('Fails if the user is not an admin and not on the ops team', async () => {
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);
      const nonAdminMember = await createTestUser(member, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            nonAdminMember,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [],
            executiveSummary.executiveSummaryId,
            Term.FALL
          )
      ).rejects.toThrow(new AccessDeniedException('edit a recruitment cycle'));
    });

    it('Fails if the executive summary does not exist', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            admin,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [],
            'nonexistent-id',
            Term.FALL
          )
      ).rejects.toThrow(new NotFoundException('Executive Summary', 'nonexistent-id'));
    });

    it('Fails if the executive summary belongs to a different organization', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      // createTestOrganization() can't be called twice in one test since it reuses the same googleAuthId,
      // so the other organization is created directly, reusing superman as its creator
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'exec-summary-other-org-cycle',
          description: 'for invalid org recruitment cycle case',
          applicationLink: '',
          userCreated: { connect: { userId: superman.userId } }
        }
      });
      const otherCar = await createTestCar(otherOrganization.organizationId, superman.userId);
      const otherExecutiveSummary = await createTestExecutiveSummary(otherOrganization, otherCar.carId, superman.userId);

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            admin,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [],
            otherExecutiveSummary.executiveSummaryId,
            Term.FALL
          )
      ).rejects.toThrow(new InvalidOrganizationException('Executive Summary'));
    });

    it('Fails if the executive summary has been deleted', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);

      await prisma.executive_Summary.update({
        where: { executiveSummaryId: executiveSummary.executiveSummaryId },
        data: { dateDeleted: new Date(), deletedBy: { connect: { userId: admin.userId } } }
      });

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            admin,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [],
            executiveSummary.executiveSummaryId,
            Term.FALL
          )
      ).rejects.toThrow(new DeletedException('Executive Summary', executiveSummary.executiveSummaryId));
    });

    it('Fails if a division is listed more than once', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);
      const division = await createTestTeamType('Mechanical', orgId);

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            admin,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [
              { teamTypeId: division.teamTypeId, newMembers: 1, returningMembers: 1 },
              { teamTypeId: division.teamTypeId, newMembers: 2, returningMembers: 2 }
            ],
            executiveSummary.executiveSummaryId,
            Term.FALL
          )
      ).rejects.toThrow(new HttpException(400, 'Each division can only be listed once per recruitment cycle'));
    });

    it('Fails if a division does not exist', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            admin,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [{ teamTypeId: 'nonexistent-division', newMembers: 1, returningMembers: 1 }],
            executiveSummary.executiveSummaryId,
            Term.FALL
          )
      ).rejects.toThrow(new NotFoundException('Team Type', 'nonexistent-division'));
    });

    it('Fails if a division belongs to a different organization', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'exec-summary-other-org-division',
          description: 'for invalid org division case',
          applicationLink: '',
          userCreated: { connect: { userId: superman.userId } }
        }
      });
      const otherOrgDivision = await createTestTeamType('Mechanical', otherOrganization.organizationId);

      await expect(
        async () =>
          await ExecSummaryServices.editRecruitmentCycle(
            admin,
            organization,
            5,
            100,
            40,
            35,
            undefined,
            undefined,
            [{ teamTypeId: otherOrgDivision.teamTypeId, newMembers: 1, returningMembers: 1 }],
            executiveSummary.executiveSummaryId,
            Term.FALL
          )
      ).rejects.toThrow(new InvalidOrganizationException('Team Type'));
    });

    it('Succeeds and edits the recruitment cycle as an admin', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);
      const mechanical = await createTestTeamType('Mechanical', orgId);
      const electrical = await createTestTeamType('Electrical', orgId);

      const edited = await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        5,
        100,
        40,
        35,
        20,
        15,
        [
          { teamTypeId: mechanical.teamTypeId, newMembers: 10, returningMembers: 4, retainedMembers: 6 },
          { teamTypeId: electrical.teamTypeId, newMembers: 8, returningMembers: 3 }
        ],
        executiveSummary.executiveSummaryId,
        Term.FALL
      );

      expect(edited.eventsHeld).toBe(5);
      expect(edited.signUps).toBe(100);
      expect(edited.onboarded).toBe(40);
      expect(edited.activeMembers).toBe(35);
      expect(edited.activeNewMembers).toBe(20);
      expect(edited.retainedMembers).toBe(15);
      expect(edited.divisionCounts).toHaveLength(2);
      const mechanicalCount = edited.divisionCounts.find((count) => count.teamType.teamTypeId === mechanical.teamTypeId);
      expect(mechanicalCount?.newMembers).toBe(10);
      expect(mechanicalCount?.returningMembers).toBe(4);
      expect(mechanicalCount?.retainedMembers).toBe(6);
      const electricalCount = edited.divisionCounts.find((count) => count.teamType.teamTypeId === electrical.teamTypeId);
      expect(electricalCount?.retainedMembers).toBeUndefined();
    });

    it('Succeeds and edits the recruitment cycle as an ops team member', async () => {
      const opsMember = await createOpsTeamAndMember(organization);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);

      const edited = await ExecSummaryServices.editRecruitmentCycle(
        opsMember,
        organization,
        5,
        100,
        40,
        35,
        undefined,
        undefined,
        [],
        executiveSummary.executiveSummaryId,
        Term.FALL
      );

      expect(edited.eventsHeld).toBe(5);
    });

    it('Updates existing division counts and removes ones that are no longer listed', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const recruitmentCycle = await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);
      const mechanical = await createTestTeamType('Mechanical', orgId);
      const electrical = await createTestTeamType('Electrical', orgId);

      await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        5,
        100,
        40,
        35,
        undefined,
        undefined,
        [
          { teamTypeId: mechanical.teamTypeId, newMembers: 10, returningMembers: 4 },
          { teamTypeId: electrical.teamTypeId, newMembers: 8, returningMembers: 3 }
        ],
        executiveSummary.executiveSummaryId,
        Term.FALL
      );

      const edited = await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        6,
        110,
        45,
        40,
        undefined,
        undefined,
        [{ teamTypeId: mechanical.teamTypeId, newMembers: 12, returningMembers: 5 }],
        executiveSummary.executiveSummaryId,
        Term.FALL
      );

      expect(edited.eventsHeld).toBe(6);
      expect(edited.divisionCounts).toHaveLength(1);
      expect(edited.divisionCounts[0].teamType.teamTypeId).toBe(mechanical.teamTypeId);
      expect(edited.divisionCounts[0].newMembers).toBe(12);
      expect(edited.divisionCounts[0].returningMembers).toBe(5);
      const storedCount = await prisma.recruitment_Division_Count.count({
        where: { recruitmentCycleId: recruitmentCycle.recruitmentCycleId }
      });
      expect(storedCount).toBe(1);
    });

    it('Clears stats passed as null and leaves stats passed as undefined unchanged', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const recruitmentCycle = await createTestRecruitmentCycle(executiveSummary.executiveSummaryId);

      await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        5,
        100,
        40,
        35,
        undefined,
        undefined,
        [],
        executiveSummary.executiveSummaryId,
        Term.FALL
      );

      await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        null,
        undefined,
        null,
        undefined,
        undefined,
        undefined,
        [],
        executiveSummary.executiveSummaryId,
        Term.FALL
      );

      const stored = await prisma.recruitment_Cycle.findUniqueOrThrow({
        where: { recruitmentCycleId: recruitmentCycle.recruitmentCycleId }
      });
      expect(stored.eventsHeld).toBeNull();
      expect(stored.signUps).toBe(100);
      expect(stored.onboarded).toBeNull();
      expect(stored.activeMembers).toBe(35);
    });

    it('Creates the recruitment cycle if the executive summary has none for the term', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const mechanical = await createTestTeamType('Mechanical', orgId);

      const edited = await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        5,
        100,
        40,
        35,
        undefined,
        undefined,
        [{ teamTypeId: mechanical.teamTypeId, newMembers: 10, returningMembers: 4 }],
        executiveSummary.executiveSummaryId,
        Term.SPRING
      );

      expect(edited.term).toBe(Term.SPRING);
      expect(edited.eventsHeld).toBe(5);
      expect(edited.divisionCounts).toHaveLength(1);
      const storedCycles = await prisma.recruitment_Cycle.findMany({
        where: { executiveSummaryId: executiveSummary.executiveSummaryId }
      });
      expect(storedCycles).toHaveLength(1);
      expect(storedCycles[0].recruitmentCycleId).toBe(edited.recruitmentCycleId);
    });

    it('Only edits the cycle of the given term', async () => {
      const admin = await createTestUser(batmanAppAdmin, orgId);
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      const fallCycle = await createTestRecruitmentCycle(executiveSummary.executiveSummaryId, Term.FALL);

      await ExecSummaryServices.editRecruitmentCycle(
        admin,
        organization,
        7,
        70,
        30,
        20,
        undefined,
        undefined,
        [],
        executiveSummary.executiveSummaryId,
        Term.SPRING
      );

      const storedFall = await prisma.recruitment_Cycle.findUniqueOrThrow({
        where: { recruitmentCycleId: fallCycle.recruitmentCycleId }
      });
      expect(storedFall.eventsHeld).toBeNull();
    });
  });
  describe('Get team attendance by week', () => {
    // 2025-09-21 is a Sunday
    const createMeeting = async (teamId: string, closedAt: Date | null, attendeeIds: string[], openedAt = closedAt) =>
      prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId,
          userCreatedId: superman.userId,
          openedAt: openedAt ?? new Date('2025-09-01T12:00:00Z'),
          closedAt,
          slackChannelId: 'channel',
          slackMessageTimestamp: 'ts',
          attendees: { connect: attendeeIds.map((userId) => ({ userId })) }
        }
      });

    const setup = async (
      seasonStartDate: Date | null = new Date('2025-09-01'),
      seasonEndDate: Date | null = new Date('2025-12-31')
    ) => {
      const executiveSummary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
      await prisma.executive_Summary.update({
        where: { executiveSummaryId: executiveSummary.executiveSummaryId },
        data: { seasonStartDate, seasonEndDate }
      });
      const teamType = await createTestTeamType('Software', orgId);
      const team = await createTestTeam(superman.userId, teamType.teamTypeId, orgId);
      const m1 = await createTestUser(member, orgId);
      await prisma.team.update({ where: { teamId: team.teamId }, data: { members: { connect: [{ userId: m1.userId }] } } });
      return { executiveSummary, teamType, team, m1 };
    };

    it('Fails if the viewer is a guest', async () => {
      const { executiveSummary, teamType } = await setup();
      await expect(
        ExecSummaryServices.getTeamAttendanceByWeek(
          organization,
          executiveSummary.executiveSummaryId,
          teamType.teamTypeId,
          guestUser
        )
      ).rejects.toThrow(new AccessDeniedException('Only members can view meeting attendance'));
    });

    it('Fails if the executive summary or team type does not exist', async () => {
      const { executiveSummary, teamType } = await setup();
      await expect(
        ExecSummaryServices.getTeamAttendanceByWeek(organization, 'nope', teamType.teamTypeId, superman)
      ).rejects.toThrow(new NotFoundException('Executive Summary', 'nope'));
      await expect(
        ExecSummaryServices.getTeamAttendanceByWeek(organization, executiveSummary.executiveSummaryId, 'nope', superman)
      ).rejects.toThrow(new NotFoundException('Team Type', 'nope'));
    });

    it('Sums multiple meetings in one week', async () => {
      const { executiveSummary, teamType, team, m1 } = await setup();
      // head + 1 member = 2 expected per meeting
      await createMeeting(team.teamId, new Date('2025-09-22T18:00:00Z'), [superman.userId, m1.userId]);
      await createMeeting(team.teamId, new Date('2025-09-25T18:00:00Z'), [m1.userId]);

      const result = await ExecSummaryServices.getTeamAttendanceByWeek(
        organization,
        executiveSummary.executiveSummaryId,
        teamType.teamTypeId,
        superman
      );

      expect(result).toHaveLength(1);
      expect(result[0].teamId).toBe(team.teamId);
      expect(result[0].weeks).toEqual([{ weekStart: new Date('2025-09-21T00:00:00Z'), attended: 3, total: 4, percent: 75 }]);
    });

    it('Omits weeks without meetings, orders weeks, and returns an empty series for a team with no meetings', async () => {
      const { executiveSummary, teamType, team, m1 } = await setup();
      const emptyTeam = await createTestTeam(superman.userId, teamType.teamTypeId, orgId);
      await createMeeting(team.teamId, new Date('2025-10-08T18:00:00Z'), [m1.userId]);
      await createMeeting(team.teamId, new Date('2025-09-22T18:00:00Z'), [m1.userId]);

      const result = await ExecSummaryServices.getTeamAttendanceByWeek(
        organization,
        executiveSummary.executiveSummaryId,
        teamType.teamTypeId,
        superman
      );

      expect(result.find((t) => t.teamId === emptyTeam.teamId)?.weeks).toEqual([]);
      expect(result.find((t) => t.teamId === team.teamId)?.weeks.map((w) => w.weekStart)).toEqual([
        new Date('2025-09-21T00:00:00Z'),
        new Date('2025-10-05T00:00:00Z')
      ]);
    });

    it('Excludes meetings outside the season and uses openedAt for unclosed meetings', async () => {
      const { executiveSummary, teamType, team, m1 } = await setup();
      await createMeeting(team.teamId, new Date('2025-08-20T18:00:00Z'), [m1.userId]);
      await createMeeting(team.teamId, new Date('2026-01-20T18:00:00Z'), [m1.userId]);
      await createMeeting(team.teamId, null, [m1.userId], new Date('2025-09-23T18:00:00Z'));

      const result = await ExecSummaryServices.getTeamAttendanceByWeek(
        organization,
        executiveSummary.executiveSummaryId,
        teamType.teamTypeId,
        superman
      );

      expect(result[0].weeks).toHaveLength(1);
      expect(result[0].weeks[0].weekStart).toEqual(new Date('2025-09-21T00:00:00Z'));
    });

    it('Leaves the season open when a start or end date is missing', async () => {
      const { executiveSummary, teamType, team, m1 } = await setup(null, null);
      await createMeeting(team.teamId, new Date('2020-01-01T18:00:00Z'), [m1.userId]);
      await createMeeting(team.teamId, new Date('2030-01-01T18:00:00Z'), [m1.userId]);

      const result = await ExecSummaryServices.getTeamAttendanceByWeek(
        organization,
        executiveSummary.executiveSummaryId,
        teamType.teamTypeId,
        superman
      );

      expect(result[0].weeks).toHaveLength(2);
    });
  });

  describe('New member calendar events', () => {
    const createEventOnCalendar = async (
      creatorId: string,
      organizationId: string,
      options: { isNewMemberCalendar: boolean; title?: string; newMemberSignUps?: number; dateDeleted?: Date }
    ) => {
      const calendar = await prisma.calendar.create({
        data: {
          name: 'Calendar',
          description: 'Calendar',
          colorHexCode: '#ffffff',
          userCreatedId: creatorId,
          organizationId,
          isNewMemberCalendar: options.isNewMemberCalendar
        }
      });
      const eventType = await prisma.event_Type.create({
        data: {
          name: 'Info Session',
          userCreatedId: creatorId,
          organizationId,
          calendars: { connect: { calendarId: calendar.calendarId } },
          requiredMembers: false,
          optionalMembers: false,
          teams: false,
          teamType: false,
          location: false,
          zoomLink: false,
          shop: false,
          machinery: false,
          workPackage: false,
          questionDocument: false,
          documents: false,
          description: false,
          onlyHeadsOrAboveForEventCreation: false,
          requiresConfirmation: false,
          sendSlackNotifications: false,
          takeAttendance: false
        }
      });
      return prisma.event.create({
        data: {
          title: options.title ?? 'Info Session',
          userCreatedId: creatorId,
          eventTypeId: eventType.eventTypeId,
          approved: 'NO_CONFLICT',
          status: 'SCHEDULED',
          newMemberSignUps: options.newMemberSignUps,
          dateDeleted: options.dateDeleted
        }
      });
    };

    describe('Get new member calendar events', () => {
      it('Fails if the viewer is a guest', async () => {
        await expect(
          async () => await ExecSummaryServices.getNewMemberCalendarEvents(organization, guestUser)
        ).rejects.toThrow(new AccessDeniedException('Only members can view new member events'));
      });

      it('Returns only events on the new member calendar, with undefined sign ups when not recorded', async () => {
        const recorded = await createEventOnCalendar(superman.userId, orgId, {
          isNewMemberCalendar: true,
          title: 'Recorded',
          newMemberSignUps: 12
        });
        const unrecorded = await createEventOnCalendar(superman.userId, orgId, {
          isNewMemberCalendar: true,
          title: 'Unrecorded'
        });
        await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: false, title: 'Other calendar' });
        await createEventOnCalendar(superman.userId, orgId, {
          isNewMemberCalendar: true,
          title: 'Deleted',
          dateDeleted: new Date()
        });

        const events = await ExecSummaryServices.getNewMemberCalendarEvents(organization, superman);

        expect(events.map((e) => e.eventId).sort()).toEqual([recorded.eventId, unrecorded.eventId].sort());
        expect(events.find((e) => e.eventId === recorded.eventId)?.signUps).toBe(12);
        expect(events.find((e) => e.eventId === unrecorded.eventId)?.signUps).toBeUndefined();
      });
    });

    describe('Edit new member sign ups', () => {
      it('Fails if the user is not an admin and not on the ops team', async () => {
        const event = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: true });
        const nonAdminMember = await createTestUser(member, orgId);

        await expect(
          async () => await ExecSummaryServices.editNewMemberSignUps(nonAdminMember, organization, event.eventId, 5)
        ).rejects.toThrow(new AccessDeniedException('edit new member sign ups'));
      });

      it('Fails if the event does not exist', async () => {
        await expect(
          async () => await ExecSummaryServices.editNewMemberSignUps(superman, organization, 'nonexistent', 5)
        ).rejects.toThrow(new NotFoundException('Event', 'nonexistent'));
      });

      it('Fails if the event belongs to a different organization', async () => {
        // createTestOrganization() can't be called twice, so create the other org directly
        const otherOrg = await prisma.organization.create({
          data: {
            name: 'Dummy Org',
            slug: 'dummy-org',
            description: 'Dummy org for cross-organization test',
            applicationLink: '',
            userCreated: { connect: { userId: superman.userId } }
          }
        });
        const event = await createEventOnCalendar(superman.userId, otherOrg.organizationId, {
          isNewMemberCalendar: true
        });

        await expect(
          async () => await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, 5)
        ).rejects.toThrow(new InvalidOrganizationException('Event'));
      });

      it('Fails if the event has been deleted', async () => {
        const event = await createEventOnCalendar(superman.userId, orgId, {
          isNewMemberCalendar: true,
          dateDeleted: new Date()
        });

        await expect(
          async () => await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, 5)
        ).rejects.toThrow(new DeletedException('Event', event.eventId));
      });

      it('Fails if the event is not on the new member calendar', async () => {
        const event = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: false });

        await expect(
          async () => await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, 5)
        ).rejects.toThrow(new HttpException(400, 'Sign ups can only be recorded for events on the new member calendar'));
      });

      it('Succeeds setting and clearing sign ups as an admin', async () => {
        const event = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: true });

        const edited = await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, 7);
        expect(edited.eventId).toBe(event.eventId);
        expect(edited.signUps).toBe(7);
        expect((await prisma.event.findUniqueOrThrow({ where: { eventId: event.eventId } })).newMemberSignUps).toBe(7);

        const cleared = await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, null);
        expect(cleared.signUps).toBeUndefined();
        expect((await prisma.event.findUniqueOrThrow({ where: { eventId: event.eventId } })).newMemberSignUps).toBeNull();
      });

      it('Leaves sign ups unchanged when undefined is passed', async () => {
        const event = await createEventOnCalendar(superman.userId, orgId, {
          isNewMemberCalendar: true,
          newMemberSignUps: 9
        });

        const unchanged = await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, undefined);

        expect(unchanged.signUps).toBe(9);
        expect((await prisma.event.findUniqueOrThrow({ where: { eventId: event.eventId } })).newMemberSignUps).toBe(9);
      });

      it('Updates the stored sign up total of the cycle the event belongs to', async () => {
        const term = getTermOfDate(new Date());
        const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
        await prisma.executive_Summary.update({
          where: { executiveSummaryId: summary.executiveSummaryId },
          data: { seasonStartDate: new Date('2000-01-01'), seasonEndDate: new Date('2100-01-01') }
        });
        const cycle = await createTestRecruitmentCycle(summary.executiveSummaryId, term);
        const otherTerm = term === Term.FALL ? Term.SPRING : Term.FALL;
        const otherCycle = await createTestRecruitmentCycle(summary.executiveSummaryId, otherTerm);
        const first = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: true });
        const second = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: true });

        await ExecSummaryServices.editNewMemberSignUps(superman, organization, first.eventId, 7);
        await ExecSummaryServices.editNewMemberSignUps(superman, organization, second.eventId, 5);
        const stored = () =>
          prisma.recruitment_Cycle.findUniqueOrThrow({ where: { recruitmentCycleId: cycle.recruitmentCycleId } });
        expect((await stored()).signUps).toBe(12);

        // the total is left unset while any held event is unrecorded, rather than reporting a low number
        await ExecSummaryServices.editNewMemberSignUps(superman, organization, first.eventId, null);
        expect((await stored()).signUps).toBeNull();

        await ExecSummaryServices.editNewMemberSignUps(superman, organization, first.eventId, 3);
        expect((await stored()).signUps).toBe(8);

        const other = await prisma.recruitment_Cycle.findUniqueOrThrow({
          where: { recruitmentCycleId: otherCycle.recruitmentCycleId }
        });
        expect(other.signUps).toBeNull();
      });

      it('Does not update a cycle whose season does not contain the event', async () => {
        const summary = await createTestExecutiveSummary(organization, car.carId, superman.userId);
        await prisma.executive_Summary.update({
          where: { executiveSummaryId: summary.executiveSummaryId },
          data: { seasonStartDate: new Date('2000-01-01'), seasonEndDate: new Date('2000-12-31') }
        });
        const cycle = await createTestRecruitmentCycle(summary.executiveSummaryId, getTermOfDate(new Date()));
        const event = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: true });

        await ExecSummaryServices.editNewMemberSignUps(superman, organization, event.eventId, 4);

        const stored = await prisma.recruitment_Cycle.findUniqueOrThrow({
          where: { recruitmentCycleId: cycle.recruitmentCycleId }
        });
        expect(stored.signUps).toBeNull();
      });

      it('Succeeds as an ops team member', async () => {
        const opsMember = await createOpsTeamAndMember(organization);
        const event = await createEventOnCalendar(superman.userId, orgId, { isNewMemberCalendar: true });

        await ExecSummaryServices.editNewMemberSignUps(opsMember, organization, event.eventId, 3);

        expect((await prisma.event.findUniqueOrThrow({ where: { eventId: event.eventId } })).newMemberSignUps).toBe(3);
      });
    });
  });
});
