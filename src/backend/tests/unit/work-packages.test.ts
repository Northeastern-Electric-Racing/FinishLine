import {
  createTestCar,
  createTestOrganization,
  createTestProject,
  createTestUser,
  createTestWorkPackage,
  resetUsers
} from '../test-utils';
import * as slackModule from '../../src/integrations/slack';
import { supermanAdmin } from '../test-data/users.test-data';
import prisma from '../../src/prisma/prisma';
import { Organization, User, WBS_Element_Status } from '@prisma/client';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import WorkPackagesService from '../../src/services/work-packages.services';
import { WorkPackage } from '../../src/prisma/context';
import { WbsNumber } from 'shared';
import { validateBlockedBys } from '../../src/utils/work-packages.utils';
import { validateProposedChangesFields } from '../../src/utils/change-requests.utils';
import { wbsNumOf } from '../../src/utils/utils';

describe('Work Package Deadline Notifications', () => {
  let orgId: string;
  let organization: Organization;
  let user: User;
  let wp: WorkPackage;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    organization = await createTestOrganization();
    orgId = organization.organizationId;
    user = await createTestUser(supermanAdmin, orgId);

    const car = await createTestCar(orgId, user.userId, 2);
    const project = await createTestProject(user, orgId, undefined, car.carId, 2, 1);
    wp = await createTestWorkPackage(user, orgId, project.projectId, 2, 1, 1);

    const team = await prisma.team.create({
      data: {
        teamName: 'Test Team',
        organizationId: orgId,
        slackId: 'test-slack-id',
        description: 'Test',
        financeTeam: false,
        operationsTeam: false,
        headId: user.userId
      }
    });

    await prisma.wBS_Element.update({
      where: {
        wbsElementId: wp.wbsElementId
      },
      data: {
        status: WBS_Element_Status.INACTIVE,
        name: 'TEST NAME'
      }
    });
    await prisma.project.update({
      where: {
        projectId: wp.projectId
      },
      data: {
        teams: {
          connect: {
            teamId: team.teamId
          }
        }
      }
    });

    vi.restoreAllMocks();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await resetUsers();
  });

  describe('send messages', () => {
    it('does not send a message for an inactive work package as its start date is two days later', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), // 2 days later
          duration: 10
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledTimes(0);
    });

    it('sends a message for an inactive work package and its start date is tomorrow', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() + 24 * 60 * 60 * 1000), // tomorrow
          duration: 10
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);
      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still inactive. The start date, 01/02/1970, is tomorrow.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('sends a message for an inactive work package and its start date is today', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now()), // today
          duration: 10
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still inactive. The start date, 01/01/1970, is today.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('sends a message for an inactive work package and its start date was yesterday', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 24 * 60 * 60 * 1000), // yesterday
          duration: 10
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still inactive. The start date, 12/31/1969, was yesterday.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('does not send a message for an inactive work package since its start date was two days ago', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), // 2 days ago
          duration: 10
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledTimes(0);
    });

    it('does not send a message for an inactive work package and its end date in two days', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000), // 5 days ago
          duration: 1
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledTimes(0);
    });

    it('sends a message for an inactive work package and its end date is tomorrow', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000), // 6 days ago
          duration: 1
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still not complete. The end date, 01/02/1970, is tomorrow.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('sends a message for an inactive work package and its end date is today', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // 7 days ago
          duration: 1
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);
      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still not complete. The end date, 01/01/1970, is today.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('sends a message for an inactive work package and its end date was yesterday', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000), // 8 days ago
          duration: 1
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still not complete. The end date, 12/31/1969, was yesterday.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('does not send a message for an inactive work package since its end date was two days ago', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000), // 9 days ago
          duration: 1
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);

      expect(sendMessageSpy).toHaveBeenCalledTimes(0);
    });

    it('sends a message for both the end date and start date being today', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now()), // today
          duration: 0
        }
      });

      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);
      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still inactive. The start date, 01/01/1970, is today.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(
          'The work package, TEST NAME (WBS Element: 2.1.1), is still not complete. The end date, 01/01/1970, is today.'
        ),
        expect.any(String),
        expect.any(String)
      );
      expect(sendMessageSpy).toHaveBeenCalledTimes(2);
    });

    it('does not send messages for work packages in a different organization', async () => {
      await prisma.work_Package.update({
        where: {
          workPackageId: wp.workPackageId
        },
        data: {
          startDate: new Date(Date.now()), // today, so it would be messaged in its own organization
          duration: 10
        }
      });

      // only the id is used to scope the query, so a copy with a different id stands in for another organization
      const otherOrganization: Organization = { ...organization, organizationId: 'other-organization-id' };
      const sendMessageSpy = vi.spyOn(slackModule, 'sendMessage').mockResolvedValue({ ok: true });
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(otherOrganization);

      expect(sendMessageSpy).toHaveBeenCalledTimes(0);
    });
  });
});

describe('validateBlockedBys', () => {
  // the work package being edited is on car 2
  const carNumber = 2;

  let organization: Organization;
  let orgId: string;
  let user: User;
  let sameProjectBlocker: WbsNumber;
  let otherProjectBlocker: WbsNumber;
  let otherCarBlocker: WbsNumber;

  beforeEach(async () => {
    organization = await createTestOrganization();
    orgId = organization.organizationId;
    user = await createTestUser(supermanAdmin, orgId);

    // car 2 has two projects: 2.1 with work package 2.1.1, and 2.2 with work package 2.2.1
    const car = await createTestCar(orgId, user.userId, carNumber);
    const project = await createTestProject(user, orgId, undefined, car.carId, carNumber, 1);
    const otherProject = await createTestProject(user, orgId, undefined, car.carId, carNumber, 2);
    const sameProjectWorkPackage = await createTestWorkPackage(user, orgId, project.projectId, carNumber, 1, 1);
    const otherProjectWorkPackage = await createTestWorkPackage(user, orgId, otherProject.projectId, carNumber, 2, 1);

    // car 3 has project 3.1 with work package 3.1.1
    const otherCar = await createTestCar(orgId, user.userId, 3);
    const otherCarProject = await createTestProject(user, orgId, undefined, otherCar.carId, 3, 1);
    const otherCarWorkPackage = await createTestWorkPackage(user, orgId, otherCarProject.projectId, 3, 1, 1);

    sameProjectBlocker = wbsNumOf(sameProjectWorkPackage.wbsElement);
    otherProjectBlocker = wbsNumOf(otherProjectWorkPackage.wbsElement);
    otherCarBlocker = wbsNumOf(otherCarWorkPackage.wbsElement);
  });

  afterEach(async () => {
    await resetUsers();
  });

  it('accepts no blockers', async () => {
    await expect(validateBlockedBys([], orgId, carNumber)).resolves.toEqual([]);
  });

  it('accepts a blocker in the same project', async () => {
    await expect(validateBlockedBys([sameProjectBlocker], orgId, carNumber)).resolves.toHaveLength(1);
  });

  it('accepts a blocker in another project on the same car', async () => {
    await expect(validateBlockedBys([otherProjectBlocker], orgId, carNumber)).resolves.toHaveLength(1);
  });

  it('accepts blockers from several projects on the same car', async () => {
    await expect(validateBlockedBys([sameProjectBlocker, otherProjectBlocker], orgId, carNumber)).resolves.toHaveLength(2);
  });

  it('rejects a blocker on another car', async () => {
    await expect(validateBlockedBys([otherCarBlocker], orgId, carNumber)).rejects.toThrow();
  });

  it('rejects the list if any blocker is on another car', async () => {
    await expect(validateBlockedBys([sameProjectBlocker, otherCarBlocker], orgId, carNumber)).rejects.toThrow();
  });
});

describe('validateProposedChangesFields blockers', () => {
  let orgId: string;
  let user: User;
  let otherProjectBlocker: WbsNumber;
  let otherCarBlocker: WbsNumber;

  beforeEach(async () => {
    const organization = await createTestOrganization();
    orgId = organization.organizationId;
    user = await createTestUser(supermanAdmin, orgId);

    const car = await createTestCar(orgId, user.userId, 2);
    const otherProject = await createTestProject(user, orgId, undefined, car.carId, 2, 2);
    otherProjectBlocker = wbsNumOf((await createTestWorkPackage(user, orgId, otherProject.projectId, 2, 2, 1)).wbsElement);

    const otherCar = await createTestCar(orgId, user.userId, 3);
    const otherCarProject = await createTestProject(user, orgId, undefined, otherCar.carId, 3, 1);
    otherCarBlocker = wbsNumOf((await createTestWorkPackage(user, orgId, otherCarProject.projectId, 3, 1, 1)).wbsElement);
  });

  afterEach(async () => {
    await resetUsers();
  });

  it('accepts a blocker in another project on the same car', async () => {
    const result = await validateProposedChangesFields({}, [], [], [otherProjectBlocker], [], orgId, 2);
    expect(result.validatedBlockedBys).toHaveLength(1);
  });

  it('rejects a blocker on another car', async () => {
    await expect(validateProposedChangesFields({}, [], [], [otherCarBlocker], [], orgId, 2)).rejects.toThrow();
  });

  it('rejects blockers when no car number is given', async () => {
    await expect(validateProposedChangesFields({}, [], [], [otherProjectBlocker], [], orgId)).rejects.toThrow();
  });
});
