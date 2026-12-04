import { describe } from 'node:test';
import { validateBlockedBys } from '../../src/utils/work-packages.utils';
import { createTestWorkPackage } from '../test-utils';
import { Organization, User } from '@prisma/client';

describe('ValidateBlockedBys Throw Errors When Car Numbers Differ', () => {
  describe('blockedBy is empty', () => {
    it('Should not throw an error due to being empty', () => {
      const result = validateBlockedBys([], 'OrganizationId', 1);
      expect(result).toStrictEqual([]);
    });
  });

  describe('blockedBy has values', () => {
    it('Has 1 valid blockedBy value and it is the only value so it should not error', async () => {
      let organization: Organization;
      let user: User;
      let projectId: string;
      const workPackage1 = await createTestWorkPackage(user, organization.organizationId, projectId, 0, 1, 1);
      // WorkPackage.wbsElement.wbsNumber
      const result = validateBlockedBys([workPackage1.wbsElement.wbsNumber], 'OrganizationId', 1);
      expect(result).toStrictEqual([]);
    });
  });
});
