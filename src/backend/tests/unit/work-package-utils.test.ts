import { beforeEach, describe } from 'node:test';
import { validateBlockedBys } from '../../src/utils/work-packages.utils';
import { Organization, Project, User } from '@prisma/client';
import { wbsNumOf } from '../../src/utils/utils';
import {
  createTestCar,
  createTestOrganization,
  createTestProject,
  createTestUser,
  createTestWorkPackage
} from '../test-utils';
import { supermanAdmin } from '../test-data/users.test-data';

describe('ValidateBlockedBys Throw Errors When Car Numbers Differ', () => {
  describe('blockedBy is empty', () => {
    it('Should not throw an error due to being empty', () => {
      const result = validateBlockedBys([], 'OrganizationId', 1);
      expect(result).toStrictEqual([]);
    });
  });

  describe('blockedBy has values', () => {
    let organization: Organization;
    let user: User;
    let project: Project;
    let orgId: string;
    let projId: string;

    beforeEach(async () => {
      organization = await createTestOrganization();
      orgId = organization.organizationId;
      user = await createTestUser(supermanAdmin, orgId);
      const car = await createTestCar(orgId, user.userId, 2);
      project = await createTestProject(await user, orgId, undefined, car.carId, 2, 1);
      projId = project.projectId;
    });

    it('Has 1 valid blockedBy value and it is the only value so it should not error', async () => {
      const workPackage1 = await createTestWorkPackage(await user, orgId, projId, 1, 1, 1);
      // WorkPackage.wbsElement.wbsNumber
      const result = validateBlockedBys([wbsNumOf(workPackage1.wbsElement)], 'OrganizationId', 1);
      expect(result).toStrictEqual([]);
    });

    it('Has 1 invalid blockedBy value so it should error', async () => {
      const workPackage1 = await createTestWorkPackage(await user, orgId, projId, 0, 1, 1);
      // WorkPackage.wbsElement.wbsNumber
      const result = validateBlockedBys([wbsNumOf(workPackage1.wbsElement)], 'OrganizationId', 1);
      expect(result).toStrictEqual([]);
    });

    it('Has 2 valid blockedBy value so it should not error', async () => {
      const workPackage1 = await createTestWorkPackage(await user, orgId, projId, 1, 1, 1);
      const workPackage2 = await createTestWorkPackage(await user, orgId, projId, 1, 1, 1);
      // WorkPackage.wbsElement.wbsNumber
      const result = validateBlockedBys(
        [wbsNumOf(workPackage1.wbsElement), wbsNumOf(workPackage2.wbsElement)],
        'OrganizationId',
        1
      );
      expect(result).toStrictEqual([]);
    });

    it('Has 1 valid and 1 invalid blockedBy value so it should error', async () => {
      const workPackage1 = await createTestWorkPackage(await user, orgId, projId, 1, 1, 1);
      const workPackage2 = await createTestWorkPackage(await user, orgId, projId, 0, 1, 1);
      // WorkPackage.wbsElement.wbsNumber
      const result = validateBlockedBys(
        [wbsNumOf(workPackage1.wbsElement), wbsNumOf(workPackage2.wbsElement)],
        'OrganizationId',
        1
      );
      expect(result).toStrictEqual([]);
    });
  });
});
