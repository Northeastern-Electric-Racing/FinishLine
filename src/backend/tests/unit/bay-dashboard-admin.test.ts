import { Bay_Dashboard_Widget_Size, Organization } from '@prisma/client';
import { createTestOrganization, createTestUser, resetUsers } from '../test-utils.js';
import { greenlanternHead, member } from '../test-data/users.test-data.js';
import {
  BayDashboardSlotCreateArgs,
  BayDashboardWidgetSize,
  BayDashboardWidgetType,
  DEFAULT_ROTATION_SECONDS
} from 'shared';
import BayDashboardAdminService from '../../src/services/bay-dashboard-admin.services.js';
import {
  AccessDeniedException,
  DeletedException,
  HttpException,
  InvalidOrganizationException,
  NotFoundException
} from '../../src/utils/errors.utils.js';
import prisma from '../../src/prisma/prisma.js';

// the size the TV lays out at each position
const SIZE_BY_POSITION: Record<number, BayDashboardWidgetSize> = {
  0: BayDashboardWidgetSize.LARGE,
  1: BayDashboardWidgetSize.MEDIUM,
  2: BayDashboardWidgetSize.SMALL
};

const textSlot = (position: number, text: string): BayDashboardSlotCreateArgs => ({
  position,
  size: SIZE_BY_POSITION[position],
  widgets: [{ type: BayDashboardWidgetType.TEXT_FIELD, text }]
});

describe('Bay Dashboard Admin Tests', () => {
  let organization: Organization;
  let orgId: string;

  beforeEach(async () => {
    organization = await createTestOrganization();
    orgId = organization.organizationId;
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('Save Bay Dashboard Config', () => {
    it('fails when a member tries to save the config', async () => {
      const regularMember = await createTestUser(member, orgId);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(regularMember, organization, [textSlot(1, 'Nope')])
      ).rejects.toThrow(new AccessDeniedException('Only heads and above can save the bay dashboard config'));
    });

    it('saves a config with a widget for a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const config = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
        {
          position: 0,
          size: BayDashboardWidgetSize.LARGE,
          widgets: [{ type: BayDashboardWidgetType.CALENDAR }]
        }
      ]);

      expect(config.slots).toHaveLength(3);
      expect(config.slots[0].position).toBe(0);
      expect(config.slots[0].size).toBe(BayDashboardWidgetSize.LARGE);
      expect(config.slots[0].widgets).toHaveLength(1);
      expect(config.slots[0].widgets[0].type).toBe(BayDashboardWidgetType.CALENDAR);
      expect(config.slots[0].widgets[0].order).toBe(0);
    });

    it('saves a stack with one row per widget, ordered by its position in the array', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const config = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
        {
          position: 1,
          size: BayDashboardWidgetSize.MEDIUM,
          widgets: [
            { type: BayDashboardWidgetType.TEXT_FIELD, text: 'first' },
            { type: BayDashboardWidgetType.CALENDAR },
            { type: BayDashboardWidgetType.OVERDUE_WORK_PACKAGES }
          ]
        }
      ]);

      expect(config.slots[1].widgets.map((widget) => [widget.type, widget.order, widget.text])).toEqual([
        [BayDashboardWidgetType.TEXT_FIELD, 0, 'first'],
        [BayDashboardWidgetType.CALENDAR, 1, undefined],
        [BayDashboardWidgetType.OVERDUE_WORK_PACKAGES, 2, undefined]
      ]);
    });

    it('saves the default widget for a position whose widgets array is empty', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const config = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
        { position: 0, size: BayDashboardWidgetSize.LARGE, widgets: [] }
      ]);

      expect(config.slots[0].widgets.map((widget) => widget.type)).toEqual([BayDashboardWidgetType.CALENDAR]);
    });

    it('returns slots ordered by position', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const config = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
        textSlot(2, 'third'),
        { position: 0, size: BayDashboardWidgetSize.LARGE, widgets: [{ type: BayDashboardWidgetType.CALENDAR }] },
        textSlot(1, 'second')
      ]);

      expect(config.slots.map((slot) => slot.position)).toEqual([0, 1, 2]);
      expect(config.slots.slice(1).map((slot) => slot.widgets[0].text)).toEqual(['second', 'third']);
    });

    it('fills positions that are left out or have no widget with their defaults', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const config = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
        { position: 0, size: BayDashboardWidgetSize.LARGE, widgets: [{ type: BayDashboardWidgetType.CALENDAR }] },
        { position: 1, size: BayDashboardWidgetSize.MEDIUM }
      ]);

      expect(config.slots.map((slot) => slot.widgets.map((widget) => widget.type))).toEqual([
        [BayDashboardWidgetType.CALENDAR],
        [BayDashboardWidgetType.OVERDUE_WORK_PACKAGES],
        [BayDashboardWidgetType.TEXT_FIELD]
      ]);
    });

    it('saves the whole default layout when no slots are given', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const config = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, []);

      expect(config.slots.map((slot) => slot.widgets.map((widget) => widget.type))).toEqual([
        [BayDashboardWidgetType.CALENDAR],
        [BayDashboardWidgetType.OVERDUE_WORK_PACKAGES],
        [BayDashboardWidgetType.TEXT_FIELD]
      ]);
    });

    it('soft deletes the previous config so only the newest stays active', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const oldConfig = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [textSlot(1, 'old')]);
      const newConfig = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [textSlot(1, 'new')]);

      const oldConfigAfterSave = await prisma.bay_Dashboard_Config.findUnique({
        where: { bayDashboardConfigId: oldConfig.bayDashboardConfigId }
      });
      expect(oldConfigAfterSave?.dateDeleted).not.toBeNull();

      const activeConfigs = await prisma.bay_Dashboard_Config.findMany({
        where: { organizationId: orgId, dateDeleted: null }
      });
      expect(activeConfigs).toHaveLength(1);
      expect(activeConfigs[0].bayDashboardConfigId).toBe(newConfig.bayDashboardConfigId);
    });

    it('fails when a widget is placed in a size it does not support', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
          { position: 2, size: BayDashboardWidgetSize.SMALL, widgets: [{ type: BayDashboardWidgetType.CALENDAR }] }
        ])
      ).rejects.toThrow(
        new HttpException(
          400,
          `Slot position 2: ${BayDashboardWidgetType.CALENDAR} widgets can't be ${BayDashboardWidgetSize.SMALL}`
        )
      );
    });

    it('keeps the previous config active when the new config fails to save', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const oldConfig = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [textSlot(1, 'old')]);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
          { position: 0, size: BayDashboardWidgetSize.LARGE, widgets: [{ type: 'NOT_A_WIDGET_TYPE' as any }] }
        ])
      ).rejects.toThrow(new HttpException(400, 'Slot position 0: NOT_A_WIDGET_TYPE is not a valid widget type'));

      const activeConfigs = await prisma.bay_Dashboard_Config.findMany({
        where: { organizationId: orgId, dateDeleted: null }
      });
      expect(activeConfigs).toHaveLength(1);
      expect(activeConfigs[0].bayDashboardConfigId).toBe(oldConfig.bayDashboardConfigId);
    });

    it('leaves another organization`s config untouched', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      // created inline rather than with createTestOrganization, which always uses the same unique slug
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'other-org',
          description: 'A second organization',
          applicationLink: '',
          userCreated: { connect: { userId: head.userId } }
        }
      });
      const otherHead = await createTestUser(
        { ...greenlanternHead, googleAuthId: 'otherOrgHead', email: 'other.head@test.com', emailId: 'other.head' },
        otherOrganization.organizationId
      );

      const otherConfig = await BayDashboardAdminService.saveBayDashboardConfig(otherHead, otherOrganization, [
        textSlot(1, 'other org')
      ]);
      await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [textSlot(1, 'this org')]);

      const otherConfigAfterSave = await prisma.bay_Dashboard_Config.findUnique({
        where: { bayDashboardConfigId: otherConfig.bayDashboardConfigId }
      });
      expect(otherConfigAfterSave?.dateDeleted).toBeNull();
    });

    it('fails when two slots share a position', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [textSlot(1, 'first'), textSlot(1, 'duplicate')])
      ).rejects.toThrow(new HttpException(400, 'Each slot must have a unique position'));
    });

    it('fails when a slot position is not part of the layout', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
          { position: 7, size: BayDashboardWidgetSize.SMALL }
        ])
      ).rejects.toThrow(new HttpException(400, 'Slot position 7 is not part of the bay dashboard layout'));
    });

    it('fails when a slot size does not match its position', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
          { position: 0, size: BayDashboardWidgetSize.SMALL }
        ])
      ).rejects.toThrow(new HttpException(400, 'Slot position 0 must be size LARGE'));
    });

    it('fails when two slots are both large', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
          { position: 0, size: BayDashboardWidgetSize.LARGE },
          { position: 1, size: BayDashboardWidgetSize.LARGE }
        ])
      ).rejects.toThrow(new HttpException(400, 'Slot position 1 must be size MEDIUM'));
    });

    it('does not change the active config when the layout check fails', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const oldConfig = await BayDashboardAdminService.saveBayDashboardConfig(head, organization, [textSlot(1, 'old')]);

      await expect(
        BayDashboardAdminService.saveBayDashboardConfig(head, organization, [
          { position: 7, size: BayDashboardWidgetSize.SMALL }
        ])
      ).rejects.toThrow(HttpException);

      const activeConfigs = await prisma.bay_Dashboard_Config.findMany({
        where: { organizationId: orgId, dateDeleted: null }
      });
      expect(activeConfigs).toHaveLength(1);
      expect(activeConfigs[0].bayDashboardConfigId).toBe(oldConfig.bayDashboardConfigId);
    });
  });

  describe('Create Bay Dashboard Countdown', () => {
    it('fails if user is not a head', async () => {
      const regularMember = await createTestUser(member, orgId);

      await expect(
        BayDashboardAdminService.createBayDashboardCountdown(
          regularMember,
          organization,
          'FHE',
          new Date('2025-04-26'),
          false
        )
      ).rejects.toThrow(new AccessDeniedException('Only heads and above can create bay dashboard countdowns'));
    });

    it('creates a countdown without an end date', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'Days Since Last Bay Clean Up',
        new Date('2026-03-07'),
        false
      );

      expect(countdown.name).toBe('Days Since Last Bay Clean Up');
      expect(countdown.startDate).toEqual(new Date('2026-03-07'));
      expect(countdown.endDate).toBeUndefined();
    });

    it('creates a countdown with an end date', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false,
        new Date('2026-04-26')
      );

      expect(countdown.name).toBe('FHE');
      expect(countdown.startDate).toEqual(new Date('2025-04-26'));
      expect(countdown.endDate).toEqual(new Date('2026-04-26'));
    });

    it('fails if end date is not after start date', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.createBayDashboardCountdown(
          head,
          organization,
          'FHE',
          new Date('2026-04-26'),
          false,
          new Date('2025-04-26')
        )
      ).rejects.toThrow(new HttpException(400, 'End date must be after start date'));
    });

    it('makes the new countdown the only primary countdown', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const oldPrimary = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        true
      );

      const newPrimary = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FSAE',
        new Date('2025-05-01'),
        true
      );

      expect(newPrimary.isPrimary).toBe(true);
      const oldPrimaryAfter = await prisma.bay_Dashboard_Countdown.findUniqueOrThrow({
        where: { bayDashboardCountdownId: oldPrimary.bayDashboardCountdownId }
      });
      expect(oldPrimaryAfter.isPrimary).toBe(false);
    });

    it('leaves the existing primary countdown when creating a secondary countdown', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const primary = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        true
      );

      const secondary = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FSAE',
        new Date('2025-05-01'),
        false
      );

      expect(secondary.isPrimary).toBe(false);
      const primaryAfter = await prisma.bay_Dashboard_Countdown.findUniqueOrThrow({
        where: { bayDashboardCountdownId: primary.bayDashboardCountdownId }
      });
      expect(primaryAfter.isPrimary).toBe(true);
    });
  });
  describe('Delete Bay Dashboard Countdown', () => {
    it('fails if user is not a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );
      const regularMember = await createTestUser(member, orgId);

      await expect(
        BayDashboardAdminService.deleteBayDashboardCountdown(regularMember, countdown.bayDashboardCountdownId, organization)
      ).rejects.toThrow(new AccessDeniedException('Only heads and above are allowed to delete bay dashboard countdowns'));
    });

    it('soft deletes a countdown for a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      await BayDashboardAdminService.deleteBayDashboardCountdown(head, countdown.bayDashboardCountdownId, organization);

      const deleted = await prisma.bay_Dashboard_Countdown.findUnique({
        where: { bayDashboardCountdownId: countdown.bayDashboardCountdownId }
      });
      expect(deleted?.dateDeleted).not.toBeNull();
      expect(deleted?.userDeletedId).toBe(head.userId);
    });

    it('fails if the countdown is already deleted', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      await BayDashboardAdminService.deleteBayDashboardCountdown(head, countdown.bayDashboardCountdownId, organization);

      await expect(
        BayDashboardAdminService.deleteBayDashboardCountdown(head, countdown.bayDashboardCountdownId, organization)
      ).rejects.toThrow(new DeletedException('Bay Dashboard Countdown', countdown.bayDashboardCountdownId));
    });

    it('fails if the countdown does not exist', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.deleteBayDashboardCountdown(head, 'fake-countdown-id', organization)
      ).rejects.toThrow(new NotFoundException('Bay Dashboard Countdown', 'fake-countdown-id'));
    });

    it('fails if the countdown belongs to another organization', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );
      // created inline rather than with createTestOrganization, which always uses the same unique slug
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'other-org',
          description: 'A second organization',
          applicationLink: '',
          userCreated: { connect: { userId: head.userId } }
        }
      });
      const otherHead = await createTestUser(
        { ...greenlanternHead, googleAuthId: 'otherOrgHead', email: 'other.head@test.com', emailId: 'other.head' },
        otherOrganization.organizationId
      );

      await expect(
        BayDashboardAdminService.deleteBayDashboardCountdown(otherHead, countdown.bayDashboardCountdownId, otherOrganization)
      ).rejects.toThrow(new InvalidOrganizationException('Bay Dashboard Countdown'));
    });
  });
  describe('Edit Bay Dashboard Countdown', () => {
    it('fails if user is not a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );
      const regularMember = await createTestUser(member, orgId);

      await expect(
        BayDashboardAdminService.editBayDashboardCountdown(
          regularMember,
          countdown.bayDashboardCountdownId,
          organization,
          'New Name',
          new Date('2025-04-26'),
          false
        )
      ).rejects.toThrow(new AccessDeniedException('Only heads and above can edit bay dashboard countdowns'));
    });

    it('edits a countdown for a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      const edited = await BayDashboardAdminService.editBayDashboardCountdown(
        head,
        countdown.bayDashboardCountdownId,
        organization,
        'Competition',
        new Date('2025-06-01'),
        false,
        new Date('2025-06-05')
      );

      expect(edited.name).toBe('Competition');
      expect(edited.startDate).toEqual(new Date('2025-06-01'));
      expect(edited.endDate).toEqual(new Date('2025-06-05'));
    });

    it('clears the end date when none is given', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false,
        new Date('2025-04-27')
      );

      const edited = await BayDashboardAdminService.editBayDashboardCountdown(
        head,
        countdown.bayDashboardCountdownId,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      expect(edited.endDate).toBeUndefined();
    });

    it('fails if end date is not after start date', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      await expect(
        BayDashboardAdminService.editBayDashboardCountdown(
          head,
          countdown.bayDashboardCountdownId,
          organization,
          'FHE',
          new Date('2025-04-26'),
          false,
          new Date('2025-04-25')
        )
      ).rejects.toThrow(new HttpException(400, 'End date must be after start date'));
    });

    it('fails if the countdown does not exist', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      await expect(
        BayDashboardAdminService.editBayDashboardCountdown(
          head,
          'fake-countdown-id',
          organization,
          'FHE',
          new Date('2025-04-26'),
          false
        )
      ).rejects.toThrow(new NotFoundException('Bay Dashboard Countdown', 'fake-countdown-id'));
    });

    it('fails if the countdown is deleted', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );
      await BayDashboardAdminService.deleteBayDashboardCountdown(head, countdown.bayDashboardCountdownId, organization);

      await expect(
        BayDashboardAdminService.editBayDashboardCountdown(
          head,
          countdown.bayDashboardCountdownId,
          organization,
          'FHE',
          new Date('2025-04-26'),
          false
        )
      ).rejects.toThrow(new DeletedException('Bay Dashboard Countdown', countdown.bayDashboardCountdownId));
    });

    it('fails if the name is only whitespace', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      await expect(
        BayDashboardAdminService.editBayDashboardCountdown(
          head,
          countdown.bayDashboardCountdownId,
          organization,
          '   ',
          new Date('2025-04-26'),
          false
        )
      ).rejects.toThrow(new HttpException(400, 'The name must be non-empty'));
    });

    it('trims the name before saving', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );

      const edited = await BayDashboardAdminService.editBayDashboardCountdown(
        head,
        countdown.bayDashboardCountdownId,
        organization,
        '  Competition  ',
        new Date('2025-04-26'),
        false
      );

      expect(edited.name).toBe('Competition');
    });

    it('fails if the countdown organizationId is different from the organizations organizationId', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        false
      );
      // created inline rather than with createTestOrganization, which always uses the same unique slug
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'other-org',
          description: 'A second organization',
          applicationLink: '',
          userCreated: { connect: { userId: head.userId } }
        }
      });
      const otherHead = await createTestUser(
        { ...greenlanternHead, googleAuthId: 'otherOrgHead', email: 'other.head@test.com', emailId: 'other.head' },
        otherOrganization.organizationId
      );

      await expect(
        BayDashboardAdminService.editBayDashboardCountdown(
          otherHead,
          countdown.bayDashboardCountdownId,
          otherOrganization,
          'FHE',
          new Date('2025-04-26'),
          false
        )
      ).rejects.toThrow(new InvalidOrganizationException('Bay Dashboard Countdown'));
    });

    it('makes the edited countdown the only primary countdown', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const oldPrimary = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        true
      );
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FSAE',
        new Date('2025-05-01'),
        false
      );

      const edited = await BayDashboardAdminService.editBayDashboardCountdown(
        head,
        countdown.bayDashboardCountdownId,
        organization,
        'FSAE',
        new Date('2025-05-01'),
        true
      );

      expect(edited.isPrimary).toBe(true);
      const oldPrimaryAfter = await prisma.bay_Dashboard_Countdown.findUniqueOrThrow({
        where: { bayDashboardCountdownId: oldPrimary.bayDashboardCountdownId }
      });
      expect(oldPrimaryAfter.isPrimary).toBe(false);
    });

    it('keeps a primary countdown primary when it is edited', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const countdown = await BayDashboardAdminService.createBayDashboardCountdown(
        head,
        organization,
        'FHE',
        new Date('2025-04-26'),
        true
      );

      const edited = await BayDashboardAdminService.editBayDashboardCountdown(
        head,
        countdown.bayDashboardCountdownId,
        organization,
        'FH+E',
        new Date('2025-04-26'),
        true
      );

      expect(edited.isPrimary).toBe(true);
    });
  });
  describe('Get Bay Dashboard Rotations', () => {
    it('fails when a member tries to get the rotation settings', async () => {
      const regularMember = await createTestUser(member, orgId);

      await expect(BayDashboardAdminService.getBayDashboardRotations(regularMember, organization)).rejects.toThrow(
        new AccessDeniedException('Only heads and above can view the bay dashboard rotation settings.')
      );
    });

    it('returns every size at the default rotation time when none are set', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const rotations = await BayDashboardAdminService.getBayDashboardRotations(head, organization);

      expect(rotations.map((rotation) => rotation.size)).toEqual(Object.values(BayDashboardWidgetSize));
      rotations.forEach((rotation) => {
        expect(rotation.rotationSeconds).toBe(DEFAULT_ROTATION_SECONDS);
      });
    });

    it('uses a saved rotation time instead of the default', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      await prisma.bay_Dashboard_Rotation.create({
        data: { organizationId: orgId, size: 'LARGE', rotationSeconds: 10, userCreatedId: head.userId }
      });

      const rotations = await BayDashboardAdminService.getBayDashboardRotations(head, organization);

      const large = rotations.find((rotation) => rotation.size === BayDashboardWidgetSize.LARGE);
      const small = rotations.find((rotation) => rotation.size === BayDashboardWidgetSize.SMALL);
      expect(large?.rotationSeconds).toBe(10);
      expect(small?.rotationSeconds).toBe(DEFAULT_ROTATION_SECONDS);
    });
  });

  describe('Edit Bay Dashboard Rotation', () => {
    // gives the organization a rotation for every widget size, each at the default 30 seconds
    const createRotations = async (userCreatedId: string, organizationId = orgId) => {
      await prisma.bay_Dashboard_Rotation.createMany({
        data: Object.values(Bay_Dashboard_Widget_Size).map((size) => ({ size, userCreatedId, organizationId }))
      });
    };

    it('fails if user is not a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      await createRotations(head.userId);
      const regularMember = await createTestUser(member, orgId);

      await expect(
        BayDashboardAdminService.editBayDashboardRotation(regularMember, organization, BayDashboardWidgetSize.SMALL, 45)
      ).rejects.toThrow(new AccessDeniedException('Only heads and above can edit bay dashboard rotation times'));
    });

    it('edits only the rotation time of the given size for a head', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      await createRotations(head.userId);

      const edited = await BayDashboardAdminService.editBayDashboardRotation(
        head,
        organization,
        BayDashboardWidgetSize.MEDIUM,
        45
      );

      expect(edited).toEqual({ size: BayDashboardWidgetSize.MEDIUM, rotationSeconds: 45 });
      const activeRotations = await prisma.bay_Dashboard_Rotation.findMany({
        where: { organizationId: orgId, dateDeleted: null }
      });
      expect(activeRotations).toHaveLength(3);
      activeRotations.forEach((rotation) =>
        expect(rotation.rotationSeconds).toBe(rotation.size === 'MEDIUM' ? 45 : 30)
      );
      const deletedRotations = await prisma.bay_Dashboard_Rotation.findMany({
        where: { organizationId: orgId, dateDeleted: { not: null } }
      });
      expect(deletedRotations).toHaveLength(1);
      expect(deletedRotations[0]).toMatchObject({ size: 'MEDIUM', rotationSeconds: 30, userDeletedId: head.userId });
    });

    it('creates the rotation if the organization has none for the size', async () => {
      const head = await createTestUser(greenlanternHead, orgId);

      const created = await BayDashboardAdminService.editBayDashboardRotation(
        head,
        organization,
        BayDashboardWidgetSize.SMALL,
        45
      );

      expect(created).toEqual({ size: BayDashboardWidgetSize.SMALL, rotationSeconds: 45 });
      const rotations = await prisma.bay_Dashboard_Rotation.findMany({ where: { organizationId: orgId } });
      expect(rotations).toHaveLength(1);
      expect(rotations[0].userCreatedId).toBe(head.userId);
    });

    it('creates a new rotation instead of editing a deleted one', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      const deleted = await prisma.bay_Dashboard_Rotation.create({
        data: { size: 'SMALL', userCreatedId: head.userId, organizationId: orgId, dateDeleted: new Date() }
      });

      await BayDashboardAdminService.editBayDashboardRotation(head, organization, BayDashboardWidgetSize.SMALL, 45);

      const active = await prisma.bay_Dashboard_Rotation.findMany({
        where: { organizationId: orgId, size: 'SMALL', dateDeleted: null }
      });
      expect(active).toHaveLength(1);
      expect(active[0].bayDashboardRotationId).not.toBe(deleted.bayDashboardRotationId);
      expect(active[0].rotationSeconds).toBe(45);
      const deletedAfter = await prisma.bay_Dashboard_Rotation.findUnique({
        where: { bayDashboardRotationId: deleted.bayDashboardRotationId }
      });
      expect(deletedAfter?.rotationSeconds).toBe(30);
    });

    it('does not edit another organization`s rotation', async () => {
      const head = await createTestUser(greenlanternHead, orgId);
      // created inline rather than with createTestOrganization, which always uses the same unique slug
      const otherOrganization = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'other-org',
          description: 'A second organization',
          applicationLink: '',
          userCreated: { connect: { userId: head.userId } }
        }
      });
      await createRotations(head.userId, otherOrganization.organizationId);

      await BayDashboardAdminService.editBayDashboardRotation(head, organization, BayDashboardWidgetSize.SMALL, 45);

      const otherRotation = await prisma.bay_Dashboard_Rotation.findFirst({
        where: { organizationId: otherOrganization.organizationId, size: 'SMALL' }
      });
      expect(otherRotation?.rotationSeconds).toBe(30);
    });
  });
});
