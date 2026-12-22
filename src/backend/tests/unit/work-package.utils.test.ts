import { Organization, User, WBS_Element_Status } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import prisma from '../../src/prisma/prisma.js';
import { getWorkPackagesBlockedBy } from '../../src/utils/work-packages.utils.js';
import {
  createTestCar,
  createTestOrganization,
  createTestProject,
  createTestUser,
  createTestWorkPackage,
  resetUsers
} from '../test-utils.js';
import { aquamanLeadership, flashAdmin, greenlanternHead, supermanAdmin } from '../test-data/users.test-data.js';

describe('getWorkPackagesBlockedBy', () => {
  let organization: Organization;
  let orgId: string;
  let user: User;
  let head: User;
  let lead: User;
  let carId: string;

  const createTeam = async (slackId: string, headId: string, leadIds: string[] = [], dateArchived?: Date) =>
    prisma.team.create({
      data: {
        teamName: `Team ${slackId}`,
        organizationId: orgId,
        slackId,
        description: 'Test',
        financeTeam: false,
        operationsTeam: false,
        headId,
        leads: { connect: leadIds.map((userId) => ({ userId })) },
        dateArchived
      }
    });

  // creates a project on car 1 with the given teams assigned to it
  const createProject = async (projectNumber: number, teamIds: string[] = []) => {
    const project = await createTestProject(user, orgId, undefined, carId, 1, projectNumber);
    if (teamIds.length > 0) {
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: { teams: { connect: teamIds.map((teamId) => ({ teamId })) } }
      });
    }
    return project;
  };

  // marks the blocked work package as blocked by the blocker
  const block = async (blockerWbsElementId: string, blockedWorkPackageId: string) =>
    prisma.work_Package.update({
      where: { workPackageId: blockedWorkPackageId },
      data: { blockedBy: { connect: { wbsElementId: blockerWbsElementId } } }
    });

  beforeEach(async () => {
    organization = await createTestOrganization();
    orgId = organization.organizationId;
    user = await createTestUser(supermanAdmin, orgId);
    head = await createTestUser(greenlanternHead, orgId);
    lead = await createTestUser(aquamanLeadership, orgId);
    ({ carId } = await createTestCar(orgId, user.userId, 1));
  });

  afterEach(async () => {
    await resetUsers();
  });

  it('returns an empty result when the work package blocks nothing', async () => {
    const project = await createProject(1);
    const wp = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);

    const result = await getWorkPackagesBlockedBy(wp.wbsElementId, orgId);

    expect(result).toEqual({ workPackages: [], recipients: [], slackChannelIds: [] });
  });

  it('only returns work packages directly blocked by the changed work package', async () => {
    const project = await createProject(1);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const direct = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 2);
    const indirect = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 3);
    await block(changed.wbsElementId, direct.workPackageId);
    await block(direct.wbsElementId, indirect.workPackageId);

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, orgId);

    expect(result.workPackages).toHaveLength(1);
    expect(result.workPackages[0]).toMatchObject({
      wbsElementId: direct.wbsElementId,
      wbsNum: { carNumber: 1, projectNumber: 1, workPackageNumber: 2 },
      name: 'WP 1.1.2',
      projectName: 'Genesis'
    });
  });

  it('includes work packages blocked in another project', async () => {
    const project = await createProject(1);
    const otherProject = await createProject(2);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const otherProjectWp = await createTestWorkPackage(user, orgId, otherProject.projectId, 1, 2, 1);
    await block(changed.wbsElementId, otherProjectWp.workPackageId);

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, orgId);

    expect(result.workPackages.map((wp) => wp.wbsNum)).toEqual([{ carNumber: 1, projectNumber: 2, workPackageNumber: 1 }]);
  });

  it("returns the blocked work package's lead, manager, team heads, team leads and Slack channels", async () => {
    const manager = await createTestUser(flashAdmin, orgId);
    const team = await createTeam('blocked-team-channel', head.userId, [lead.userId]);
    const project = await createProject(1);
    const blockedProject = await createProject(2, [team.teamId]);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const blocked = await createTestWorkPackage(user, orgId, blockedProject.projectId, 1, 2, 1);
    await prisma.wBS_Element.update({ where: { wbsElementId: blocked.wbsElementId }, data: { managerId: manager.userId } });
    await block(changed.wbsElementId, blocked.workPackageId);

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, orgId);

    // user is the blocked work package's lead
    const expectedIds = [user.userId, manager.userId, head.userId, lead.userId].sort();
    expect(result.workPackages[0].recipients.map((recipient) => recipient.userId).sort()).toEqual(expectedIds);
    expect(result.workPackages[0].slackChannelIds).toEqual(['blocked-team-channel']);
    expect(result.recipients.map((recipient) => recipient.userId).sort()).toEqual(expectedIds);
    expect(result.slackChannelIds).toEqual(['blocked-team-channel']);
  });

  it('returns each recipient and channel once when several blocked work packages share them', async () => {
    const team = await createTeam('shared-channel', head.userId, [lead.userId]);
    // a second team with the same head, and the first team's lead as its lead too
    const otherTeam = await createTeam('other-channel', head.userId, [lead.userId]);
    const project = await createProject(1);
    const sharedProject = await createProject(2, [team.teamId]);
    const otherProject = await createProject(3, [team.teamId, otherTeam.teamId]);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const firstBlocked = await createTestWorkPackage(user, orgId, sharedProject.projectId, 1, 2, 1);
    const secondBlocked = await createTestWorkPackage(user, orgId, sharedProject.projectId, 1, 2, 2);
    const thirdBlocked = await createTestWorkPackage(user, orgId, otherProject.projectId, 1, 3, 1);
    await block(changed.wbsElementId, firstBlocked.workPackageId);
    await block(changed.wbsElementId, secondBlocked.workPackageId);
    await block(changed.wbsElementId, thirdBlocked.workPackageId);

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, orgId);

    expect(result.workPackages).toHaveLength(3);
    // user is the lead and manager of every work package, so they are listed once too
    expect(result.recipients.map((recipient) => recipient.userId).sort()).toEqual(
      [user.userId, head.userId, lead.userId].sort()
    );
    expect(result.slackChannelIds.sort()).toEqual(['other-channel', 'shared-channel']);
    // the third work package's two teams share a head and a lead
    const third = result.workPackages.find((wp) => wp.wbsElementId === thirdBlocked.wbsElementId);
    expect(third?.recipients.map((recipient) => recipient.userId).sort()).toEqual(
      [user.userId, head.userId, lead.userId].sort()
    );
    expect(third?.slackChannelIds.sort()).toEqual(['other-channel', 'shared-channel']);
  });

  it('skips deleted work packages and archived teams', async () => {
    const archivedTeam = await createTeam('archived-channel', head.userId, [lead.userId], new Date());
    const project = await createProject(1);
    const blockedProject = await createProject(2, [archivedTeam.teamId]);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const blocked = await createTestWorkPackage(user, orgId, blockedProject.projectId, 1, 2, 1);
    const deleted = await createTestWorkPackage(user, orgId, blockedProject.projectId, 1, 2, 2);
    await block(changed.wbsElementId, blocked.workPackageId);
    await block(changed.wbsElementId, deleted.workPackageId);
    await prisma.wBS_Element.update({ where: { wbsElementId: deleted.wbsElementId }, data: { dateDeleted: new Date() } });

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, orgId);

    expect(result.workPackages.map((wp) => wp.wbsElementId)).toEqual([blocked.wbsElementId]);
    // the archived team's head and lead are left out, only the work package's own lead and manager remain
    expect(result.recipients.map((recipient) => recipient.userId)).toEqual([user.userId]);
    expect(result.slackChannelIds).toEqual([]);
  });

  it('skips work packages that are already complete', async () => {
    const project = await createProject(1);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const open = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 2);
    const complete = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 3);
    await block(changed.wbsElementId, open.workPackageId);
    await block(changed.wbsElementId, complete.workPackageId);
    await prisma.wBS_Element.update({
      where: { wbsElementId: complete.wbsElementId },
      data: { status: WBS_Element_Status.COMPLETE }
    });

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, orgId);

    expect(result.workPackages.map((wp) => wp.wbsElementId)).toEqual([open.wbsElementId]);
  });

  it('returns an empty result for a work package in a different organization', async () => {
    const project = await createProject(1);
    const changed = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 1);
    const blocked = await createTestWorkPackage(user, orgId, project.projectId, 1, 1, 2);
    await block(changed.wbsElementId, blocked.workPackageId);

    const result = await getWorkPackagesBlockedBy(changed.wbsElementId, 'other-organization-id');

    expect(result).toEqual({ workPackages: [], recipients: [], slackChannelIds: [] });
  });
});
