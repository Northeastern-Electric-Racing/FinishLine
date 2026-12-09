import { afterEach, beforeEach, describe } from 'node:test';
import { validateBlockedBys } from '../../src/utils/work-packages.utils';
import { Organization, Project, User } from '@prisma/client';
import { wbsNumOf } from '../../src/utils/utils';
import {
  createTestCar,
  createTestOrganization,
  createTestProject,
  createTestUser,
  createTestWorkPackage,
  resetUsers
} from '../test-utils';
import { supermanAdmin } from '../test-data/users.test-data';
import prisma from '../../src/prisma/prisma';
import { UserSettings } from 'shared';
import userSecureSettingsTransformer from '../../src/transformers/user-secure-settings.transformer';

describe('ValidateBlockedBys Throw Errors When Car Numbers Differ', () => {
  describe('blockedBy is empty', () => {
    it('Should not throw an error due to being empty', async () => {
      await expect(validateBlockedBys([], 'OrganizationId', 1)).resolves.not.toThrow();
    });
  });

  describe('blockedBy has values', () => {
    let organization: Organization;
    let user: User;
    let project: Project;
    let orgId: string;
    let projId: string;
    let uId: string;
    let cId: string;

    beforeEach(async () => {
      organization = await createTestOrganization();
      orgId = organization.organizationId;
      const userSettings = await prisma.user_Settings.create({
        data: {
          userId: '1234'
        }
      });
      user = await createTestUser(supermanAdmin, orgId, userSettings);
      uId = user.userId;
      const car = await createTestCar(orgId, uId, 2);
      cId = car.carId;

      project = await createTestProject(user, orgId, '1', cId, 2, 1);
      projId = project.projectId;
    });

    afterEach(async () => {
      await resetUsers();
    });

    it('Has 1 valid blockedBy value and it is the only value so it should not error', async () => {
      const workPackage1 = await createTestWorkPackage(user, orgId, projId, 1, 1, 1);

      await expect(validateBlockedBys([wbsNumOf(workPackage1.wbsElement)], 'OrganizationId', 1)).resolves.not.toThrow();
    });

    it('Has 1 invalid blockedBy value so it should error', async () => {
      const workPackage1 = await createTestWorkPackage(user, orgId, projId, 0, 1, 1);

      await expect(validateBlockedBys([wbsNumOf(workPackage1.wbsElement)], 'OrganizationId', 1)).resolves.toThrow();
    });

    it('Has 2 valid blockedBy value so it should not error', async () => {
      const workPackage1 = await createTestWorkPackage(user, orgId, projId, 1, 1, 1);
      const workPackage2 = await createTestWorkPackage(user, orgId, projId, 1, 1, 1);

      await expect(
        validateBlockedBys([wbsNumOf(workPackage1.wbsElement), wbsNumOf(workPackage2.wbsElement)], 'OrganizationId', 1)
      ).resolves.not.toThrow();
    });

    it('Has 1 valid and 1 invalid blockedBy value so it should error', async () => {
      const workPackage1 = await createTestWorkPackage(user, orgId, projId, 1, 1, 1);
      const workPackage2 = await createTestWorkPackage(user, orgId, projId, 0, 1, 1);

      const result = validateBlockedBys(
        [wbsNumOf(workPackage1.wbsElement), wbsNumOf(workPackage2.wbsElement)],
        'OrganizationId',
        1
      );
      expect(
        validateBlockedBys([wbsNumOf(workPackage1.wbsElement), wbsNumOf(workPackage2.wbsElement)], 'OrganizationId', 1)
      ).toThrow();
    });
  });
});
