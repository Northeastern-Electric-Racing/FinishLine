import { Calendar, Conflict_Status, Event_Status, Organization, User } from '@prisma/client';
import CalendarService from '../../src/services/calendar.services';
import {
  AccessDeniedAdminOnlyException,
  AccessDeniedException,
  DeletedException,
  NotFoundException,
  InvalidOrganizationException,
  HttpException
} from '../../src/utils/errors.utils';
import {
  batmanAppAdmin,
  wonderwomanGuest,
  supermanAdmin,
  theVisitorGuest,
  alfred,
  greenlanternHead,
  aquamanLeadership,
  robinMember
} from '../test-data/users.test-data';
import { createTestOrganization, createTestUser, resetUsers } from '../test-utils';
import prisma from '../../src/prisma/prisma';
import {
  EventType,
  Machinery,
  ScheduleSlotCreateArgs,
  Shop,
  EventDetail,
  User as SharedUser,
  SlackMentionType
} from 'shared';
import * as slackUtils from '../../src/utils/slack.utils';

// event mutations return no body, so tests read the event back the way its detail popup does
const getEventDetail = (submitter: SharedUser | User, eventId: string, organization: Organization) =>
  CalendarService.getSingleEvent(submitter as SharedUser, eventId, organization);

const getCreatedEvent = async (
  submitter: SharedUser | User,
  created: Promise<{ eventId: string }>,
  organization: Organization
): Promise<EventDetail> => getEventDetail(submitter, (await created).eventId, organization);

describe('Calendar Tests', () => {
  let orgId: string;
  let organization: Organization;
  let adminUser: User;
  let calendar: Calendar;
  let shop: Shop;
  let machinery: Machinery;
  let shopId: string;
  let eventType: EventType;

  beforeEach(async () => {
    organization = await createTestOrganization();
    orgId = organization.organizationId;
    adminUser = await createTestUser(batmanAppAdmin, orgId);

    calendar = await prisma.calendar.create({
      data: {
        name: 'Engineering Team Calendar',
        description: 'Tracks all engineering team events, meetings, and deadlines.',
        colorHexCode: '#3498db',
        userCreated: { connect: { userId: adminUser.userId } },
        dateCreated: new Date(),
        organization: { connect: { organizationId: organization.organizationId } }
      }
    });

    shop = await CalendarService.createShop(
      adminUser,
      'Precision Manufacturing Lab',
      'Manufacturing facility equipped with advanced machinery and tools for engineering',
      organization
    );
    ({ shopId } = shop);

    const createdMachinery = await CalendarService.createMachinery(adminUser, 'Original Machinery Name', organization);
    machinery = await CalendarService.addMachineryToShop(
      adminUser,
      createdMachinery.machineryId,
      shop.shopId,
      1,
      organization
    );
    eventType = await CalendarService.createEventType(
      adminUser,
      'Team Meeting',
      [calendar.calendarId],
      organization,
      true, // requiredMembers
      true, // optionalMembers
      true, // teams
      false, // teamType
      true, // location
      true, // zoomLink
      true, // shop
      true, // machinery
      false, // workPackage
      true, // questionDocument
      true, // documents
      true, // description
      true, // onlyHeadsOrAbove
      false, // requiresConfirmation - changed to false so tests don't need initialDateScheduled
      true, // sendSlackNotifications
      false // takeAttendance
    );
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('edit calendar', () => {
    it('fails if user is not an admin', async () => {
      const member = await createTestUser(wonderwomanGuest, orgId);

      const calendar = await prisma.calendar.create({
        data: {
          name: 'Test Calendar',
          description: 'Test',
          colorHexCode: '#000000',
          userCreatedId: member.userId,
          organizationId: orgId
        }
      });

      await expect(
        CalendarService.editCalendar(
          member,
          calendar.calendarId,
          'Updated Name',
          'Updated Description',
          '#FF0000',
          false,
          false,
          organization
        )
      ).rejects.toThrow(new AccessDeniedException('Only admins can edit calendars'));
    });

    it('succeeds for admin', async () => {
      const calendar = await prisma.calendar.create({
        data: {
          name: 'Original Calendar',
          description: 'Original Description',
          colorHexCode: '#00FF00',
          userCreatedId: adminUser.userId,
          organizationId: orgId
        }
      });

      const result = await CalendarService.editCalendar(
        adminUser,
        calendar.calendarId,
        'Updated Calendar',
        'Updated Description',
        '#0000FF',
        false,
        false,
        organization
      );

      expect(result.calendarId).toBe(calendar.calendarId);
      expect(result.name).toBe('Updated Calendar');
      expect(result.description).toBe('Updated Description');
      expect(result.color).toBe('#0000FF');
    });

    it('fails if calendar not found', async () => {
      await expect(
        CalendarService.editCalendar(
          adminUser,
          'non-existent-id',
          'Updated Name',
          'Updated Description',
          '#FF0000',
          false,
          false,
          organization
        )
      ).rejects.toThrow(new NotFoundException('Calendar', 'non-existent-id'));
    });

    it('fails if calendar already deleted', async () => {
      const calendar = await prisma.calendar.create({
        data: {
          name: 'Already Deleted',
          description: 'Test',
          colorHexCode: '#0000FF',
          userCreatedId: adminUser.userId,
          organizationId: orgId,
          dateDeleted: new Date()
        }
      });

      await expect(
        CalendarService.editCalendar(
          adminUser,
          calendar.calendarId,
          'Updated Name',
          'Updated Description',
          '#FF0000',
          false,
          false,
          organization
        )
      ).rejects.toThrow(new DeletedException('Calendar', calendar.calendarId));
    });
  });

  describe('delete calendar', () => {
    it('fails if user is not an admin', async () => {
      const member = await createTestUser(wonderwomanGuest, orgId);

      const calendar = await prisma.calendar.create({
        data: {
          name: 'Test Calendar',
          description: 'Test',
          colorHexCode: '#000000',
          userCreatedId: member.userId,
          organizationId: orgId
        }
      });

      await expect(CalendarService.deleteCalendar(member, calendar.calendarId, organization)).rejects.toThrow(
        new AccessDeniedException('Only admins can delete calendars')
      );
    });

    it('succeeds for admin', async () => {
      const calendar = await prisma.calendar.create({
        data: {
          name: 'Admin Delete Calendar',
          description: 'Test',
          colorHexCode: '#00FF00',
          userCreatedId: adminUser.userId,
          organizationId: orgId
        }
      });

      const result = await CalendarService.deleteCalendar(adminUser, calendar.calendarId, organization);

      expect(result.calendarId).toBe(calendar.calendarId);
      expect(result.name).toBe('Admin Delete Calendar');
      expect(result.description).toBe('Test');
      expect(result.color).toBe('#00FF00');
      expect(result.userCreated.userId).toBe(adminUser.userId);
    });

    it('fails if calendar not found', async () => {
      await expect(CalendarService.deleteCalendar(adminUser, 'non-existent-id', organization)).rejects.toThrow(
        new NotFoundException('Calendar', 'non-existent-id')
      );
    });

    it('fails if calendar already deleted', async () => {
      const calendar = await prisma.calendar.create({
        data: {
          name: 'Already Deleted',
          description: 'Test',
          colorHexCode: '#0000FF',
          userCreatedId: adminUser.userId,
          organizationId: orgId,
          dateDeleted: new Date() // Already deleted
        }
      });

      await expect(CalendarService.deleteCalendar(adminUser, calendar.calendarId, organization)).rejects.toThrow(
        new DeletedException('Calendar', calendar.calendarId)
      );
    });
  });

  describe('Create EventType', () => {
    it('Fails if user is not an admin', async () => {
      await expect(
        async () =>
          await CalendarService.createEventType(
            await createTestUser(theVisitorGuest, orgId),
            'Team Meeting',
            [calendar.calendarId],
            organization,
            true,
            true,
            true,
            false,
            false,
            true,
            false,
            false,
            false,
            true,
            true,
            false,
            true,
            false,
            false,
            false
          )
      ).rejects.toThrow(new AccessDeniedAdminOnlyException('create event type'));
    });

    it('Succeeds and creates an event type', async () => {
      const result = await CalendarService.createEventType(
        await createTestUser(supermanAdmin, orgId),
        'Meeting',
        [],
        organization,
        true,
        true,
        true,
        false,
        false,
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        true,
        false,
        false,
        false
      );

      expect(result.name).toEqual('Meeting');
      expect(result.requiredMembers).toBe(true);
      expect(result.optionalMembers).toBe(true);
      expect(result.teams).toBe(true);
      expect(result.teamType).toBe(false);
      expect(result.location).toBe(false);
      expect(result.zoomLink).toBe(true);
      expect(result.shop).toBe(true);
      expect(result.machinery).toBe(false);
      expect(result.workPackage).toBe(false);
      expect(result.questionDocument).toBe(false);
      expect(result.documents).toBe(false);
      expect(result.description).toBe(false);
      expect(result.onlyHeadsOrAboveForEventCreation).toBe(true);
      expect(result.requiresConfirmation).toBe(false);
      expect(result.sendSlackNotifications).toBe(false);
      expect(result.takeAttendance).toBe(false);
    });

    it('fails if attendance is enabled without teams', async () => {
      await expect(
        CalendarService.createEventType(
          await createTestUser(supermanAdmin, orgId),
          'Meeting',
          [],
          organization,
          true,
          true,
          false, // teams
          false,
          false,
          true,
          true,
          false,
          false,
          false,
          false,
          false,
          true,
          false,
          false,
          true // takeAttendance
        )
      ).rejects.toThrow(new HttpException(400, 'Event types that take attendance must have teams enabled'));
    });
  });

  describe('Create Machinery', () => {
    it('Fails if user is not an admin', async () => {
      await expect(
        async () =>
          await CalendarService.createMachinery(
            await createTestUser(wonderwomanGuest, orgId),
            'Captain America Shield Press',
            organization
          )
      ).rejects.toThrow(new AccessDeniedAdminOnlyException('create machinery'));
    });

    it('Succeeds and creates machinery', async () => {
      const createdMachinery = await CalendarService.createMachinery(adminUser, 'Iron Man Mark 42 CNC Mill', organization);
      const result = await CalendarService.addMachineryToShop(
        adminUser,
        createdMachinery.machineryId,
        shop.shopId,
        2,
        organization
      );

      expect(result.name).toEqual('Iron Man Mark 42 CNC Mill');
      expect(result.shops).toHaveLength(1);
      expect(result.shops[0].quantity).toBe(2);
      expect(result.shops[0].shop.name).toBe('Precision Manufacturing Lab');
      expect(result.shops[0].description).toBe(undefined);
    });
  });

  describe('Edit Machinery', () => {
    it('Fails if user is not a head or above', async () => {
      await expect(
        async () =>
          await CalendarService.editMachinery(
            await createTestUser(wonderwomanGuest, orgId),
            machinery.machineryId,
            'Updated Machinery Name',
            organization
          )
      ).rejects.toThrow(new AccessDeniedException('Only heads and above can edit machinery'));
    });

    it('Fails if machinery does not exist', async () => {
      const nonExistentId = 'non-existent-id';
      await expect(
        async () => await CalendarService.editMachinery(adminUser, nonExistentId, 'Updated Machinery Name', organization)
      ).rejects.toThrow(new NotFoundException('Machinery', nonExistentId));
    });

    it('Fails if shop does not exist', async () => {
      const nonExistentShopId = 'non-existent-shop-id';
      await expect(
        async () =>
          await CalendarService.addMachineryToShop(
            adminUser,
            machinery.machineryId,
            nonExistentShopId,
            2,
            organization,
            shop.shopId
          )
      ).rejects.toThrow(new NotFoundException('Shop', nonExistentShopId));
    });

    it('Succeeds and updates machinery for head user', async () => {
      await CalendarService.editMachinery(adminUser, machinery.machineryId, 'Updated Machinery Name', organization);
      const result = await CalendarService.addMachineryToShop(
        adminUser,
        machinery.machineryId,
        shop.shopId,
        3,
        organization,
        shop.shopId
      );

      expect(result.name).toEqual('Updated Machinery Name');
      expect(result.shops).toHaveLength(1);
      expect(result.shops[0].quantity).toBe(3);
      expect(result.shops[0].shop.name).toBe('Precision Manufacturing Lab');
    });

    it('Succeeds and updates machinery for admin user', async () => {
      await CalendarService.editMachinery(adminUser, machinery.machineryId, 'Admin Updated Machinery', organization);
      const result = await CalendarService.addMachineryToShop(
        adminUser,
        machinery.machineryId,
        shop.shopId,
        5,
        organization,
        shop.shopId
      );

      expect(result.name).toEqual('Admin Updated Machinery');
      expect(result.shops).toHaveLength(1);
      expect(result.shops[0].quantity).toBe(5);
      expect(result.shops[0].shop.name).toBe('Precision Manufacturing Lab');
    });

    it('Succeeds and updates machinery without description', async () => {
      await CalendarService.editMachinery(adminUser, machinery.machineryId, 'No Description Machinery', organization);
      const result = await CalendarService.addMachineryToShop(
        adminUser,
        machinery.machineryId,
        shop.shopId,
        2,
        organization,
        shop.shopId
      );

      expect(result.name).toEqual('No Description Machinery');
      expect(result.shops).toHaveLength(1);
      expect(result.shops[0].quantity).toBe(2);
    });

    it('Succeeds and updates machinery to a different shop', async () => {
      // Create a newshop
      const newShop = await CalendarService.createShop(
        adminUser,
        'Electronics Lab',
        'Electronics testing facility',
        organization
      );

      //Check that the machinery original shop is not the new shop before editing
      expect(machinery.shops[0].shop.shopId).not.toBe(newShop.shopId);

      // Get the original shop ID to pass to addMachineryToShop
      const [originalShopMachinery] = machinery.shops;
      const {
        shop: { shopId: originalShopId }
      } = originalShopMachinery;

      await CalendarService.editMachinery(adminUser, machinery.machineryId, 'Updated Shop to Electronics Lab', organization);
      const result = await CalendarService.addMachineryToShop(
        adminUser,
        machinery.machineryId,
        newShop.shopId,
        5,
        organization,
        originalShopId
      );

      expect(result.name).toEqual('Updated Shop to Electronics Lab');
      expect(result.shops).toHaveLength(1);
      expect(result.shops[0].quantity).toBe(5);
      expect(result.shops[0].shop.name).toBe('Electronics Lab');
      expect(result.shops[0].shop.shopId).toBe(newShop.shopId);
    });
  });

  describe('Shop Tests', () => {
    describe('create shop', () => {
      it('fails if user is not an admin', async () => {
        await expect(
          CalendarService.createShop(await createTestUser(wonderwomanGuest, orgId), 'Non-Admin Shop', 'desc', organization)
        ).rejects.toThrow(new AccessDeniedAdminOnlyException('create shop'));
      });

      it('succeeds for admin', async () => {
        const admin = await createTestUser(supermanAdmin, orgId);

        const result = await CalendarService.createShop(admin, 'Demo Shop', 'A seeded demo shop', organization);

        expect(result.name).toBe('Demo Shop');
        expect(result.description).toBe('A seeded demo shop');
        expect(result.userCreated.userId).toBe(admin.userId);
      });

      it('fails on duplicate name', async () => {
        await CalendarService.createShop(await createTestUser(supermanAdmin, orgId), 'UniqueName', 'first', organization);

        await expect(
          CalendarService.createShop(await createTestUser(alfred, orgId), 'UniqueName', 'second attempt', organization)
        ).rejects.toBeTruthy();
      });
    });
  });

  describe('Delete shop', () => {
    it('fails if user is not head or above', async () => {
      await expect(
        CalendarService.deleteShop(await createTestUser(wonderwomanGuest, orgId), shop.shopId, organization)
      ).rejects.toBeInstanceOf(AccessDeniedAdminOnlyException);
    });
    it('succeeds for admin', async () => {
      const result = await CalendarService.deleteShop(adminUser, shop.shopId, organization);
      expect(result.shopId).toBe(shop.shopId);
      // verify soft delete happened
      const row = await prisma.shop.findUnique({ where: { shopId } });
      expect(row?.dateDeleted).not.toBeNull();
    });
    it('fails if shop does not exist', async () => {
      await expect(CalendarService.deleteShop(adminUser, 'non-existent-id', organization)).rejects.toBeInstanceOf(
        NotFoundException
      );
    });
    it('fails if shop is already deleted', async () => {
      await CalendarService.deleteShop(adminUser, shop.shopId, organization);
      await expect(CalendarService.deleteShop(adminUser, shop.shopId, organization)).rejects.toBeInstanceOf(
        NotFoundException
      );
    });
    it('also deletes associated shopMachinery bridge rows', async () => {
      // create a machinery that links to this shop
      const createdMachinery = await CalendarService.createMachinery(adminUser, 'Bridge-Linked', organization);
      await CalendarService.addMachineryToShop(adminUser, createdMachinery.machineryId, shop.shopId, 1, organization);
      //confirm the bridge row exists before delete
      const before = await prisma.shop_Machinery.count({ where: { shopId } });
      expect(before).toBeGreaterThan(0);
      // delete shop
      await CalendarService.deleteShop(adminUser, shop.shopId, organization);
      // the bridge should be cleaned up
      const after = await prisma.shop_Machinery.count({ where: { shopId } });
      expect(after).toBe(0);
      // the shop should be soft-deleted
      const deletedShop = await prisma.shop.findUnique({ where: { shopId } });
      expect(deletedShop?.dateDeleted).not.toBeNull();
    });
    it('fails if shop belongs to a different organization', async () => {
      const otherOrg = await prisma.organization.create({
        data: {
          name: 'Other Org (calendar test)',
          slug: 'other-org-calendar-1',
          description: 'for cross-org negative case',
          applicationLink: '',
          userCreated: { connect: { userId: adminUser.userId } }
        }
      });
      const AdminInOtherOrg = await createTestUser(alfred, otherOrg.organizationId);
      await expect(CalendarService.deleteShop(AdminInOtherOrg, shop.shopId, otherOrg)).rejects.toThrow(
        new InvalidOrganizationException('Shop')
      );
    });
  });

  describe('Shop: edit', () => {
    it('fails if user is not admin', async () => {
      const created = await CalendarService.createShop(adminUser, 'Shop A', 'Desc A', organization);
      await expect(
        CalendarService.editShop(
          await createTestUser(wonderwomanGuest, orgId),
          created.shopId,
          'New Name',
          'New Desc',
          organization
        )
      ).rejects.toBeInstanceOf(AccessDeniedAdminOnlyException);
    });

    it('succeeds for admin', async () => {
      const created = await CalendarService.createShop(adminUser, 'Shop B', 'Desc B', organization);
      const updated = await CalendarService.editShop(
        adminUser,
        created.shopId,
        'Updated Shop Name',
        'Updated Description',
        organization
      );
      expect(updated.shopId).toBe(created.shopId);
      expect(updated.name).toBe('Updated Shop Name');
      expect(updated.description).toBe('Updated Description');
      expect(updated.userCreated.userId).toBe(created.userCreated.userId);
      expect(updated.dateCreated).toBeTruthy();
    });

    it('fails if shop does not exist', async () => {
      await expect(
        CalendarService.editShop(adminUser, 'non-existent-id', 'Name', 'Desc', organization)
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('fails if shop is soft-deleted', async () => {
      const created = await CalendarService.createShop(adminUser, 'Shop D', 'Desc D', organization);
      await CalendarService.deleteShop(adminUser, created.shopId, organization);
      await expect(CalendarService.editShop(adminUser, created.shopId, 'X', 'Y', organization)).rejects.toBeInstanceOf(
        DeletedException
      );
    });
  });

  describe('Main Calendar Tests', () => {
    describe('create calendar', () => {
      it('fails if user is not an admin', async () => {
        await expect(
          CalendarService.createCalendar(
            await createTestUser(wonderwomanGuest, orgId),
            'Non-Admin Calendar',
            'desc',
            '#3498DB',
            false,
            false,
            organization
          )
        ).rejects.toThrow(new AccessDeniedAdminOnlyException('create calendar'));
      });
      it('succeeds for admin', async () => {
        const result = await CalendarService.createCalendar(
          adminUser,
          'Cool Calendar',
          'A very cool calendar',
          '#3498DB',
          false,
          false,
          organization
        );
        expect(result.name).toBe('Cool Calendar');
        expect(result.description).toBe('A very cool calendar');
        expect(result.color).toBe('#3498DB');
        expect(result.userCreated.userId).toBe(adminUser.userId);
      });
      it('fails on duplicate name', async () => {
        await CalendarService.createCalendar(
          adminUser,
          'Cool Calendar',
          'A very cool calendar',
          '#3498DB',
          false,
          false,
          organization
        );
        await expect(
          CalendarService.createCalendar(
            adminUser,
            'Cool Calendar',
            'A very cool calendar, but not quite as cool',
            '#0062a3ff',
            false,
            false,
            organization
          )
        ).rejects.toBeTruthy();
      });
    });
  });
  describe('Edit EventType', () => {
    let eventType: EventType;

    beforeEach(async () => {
      eventType = await CalendarService.createEventType(
        adminUser,
        'Initial Event Type',
        [calendar.calendarId],
        organization,
        true,
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
        true,
        false,
        false
      );
    });

    it('fails if user is not an admin', async () => {
      const guest = await createTestUser(wonderwomanGuest, orgId);
      await expect(
        CalendarService.editEventType(
          eventType.eventTypeId,
          guest,
          [calendar.calendarId],
          organization,
          'Initial Event Type',
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false
        )
      ).rejects.toThrow(new AccessDeniedAdminOnlyException('edit event type'));
    });

    it('fails if any provided calendar does not exist', async () => {
      const invalidCalendarId = 'non-existent-calendar-id';
      await expect(
        CalendarService.editEventType(
          eventType.eventTypeId,
          adminUser,
          [invalidCalendarId],
          organization,
          'Initial Event Type 2',
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          true,
          false
        )
      ).rejects.toThrow(new NotFoundException('Calendar', invalidCalendarId));
    });

    it('fails if a calendar belongs to a different organization', async () => {
      const otherOrg = await prisma.organization.create({
        data: {
          name: 'Different Org',
          slug: 'different-org-calendar',
          description: 'for invalid org calendar case',
          applicationLink: '',
          userCreated: { connect: { userId: adminUser.userId } }
        }
      });

      const foreignCalendar = await prisma.calendar.create({
        data: {
          name: 'Foreign Calendar',
          description: 'Calendar from another org',
          colorHexCode: '#ff0000',
          userCreatedId: adminUser.userId,
          organizationId: otherOrg.organizationId
        }
      });

      await expect(
        CalendarService.editEventType(
          eventType.eventTypeId,
          adminUser,
          [foreignCalendar.calendarId],
          organization,
          'Initial Event Type',
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false
        )
      ).rejects.toThrow(new InvalidOrganizationException('Calendar'));
    });

    it('fails if event type does not exist', async () => {
      const nonExistentId = 'non-existent-event-type-id';
      await expect(
        CalendarService.editEventType(
          nonExistentId,
          adminUser,
          [calendar.calendarId],
          organization,
          'Non Existent Event Type',
          false,
          false,
          true,
          false,
          false,
          true,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          true,
          false,
          false
        )
      ).rejects.toThrow(new NotFoundException('Event Type', nonExistentId));
    });

    it('succeeds and updates event type fields', async () => {
      const result = await CalendarService.editEventType(
        eventType.eventTypeId,
        adminUser,
        [calendar.calendarId],
        organization,
        'Initial Event Type 2',
        true,
        true,
        false,
        false,
        true,
        false,
        true,
        true,
        true,
        false,
        true,
        false,
        false,
        false,
        false,
        false
      );

      expect(result.name).toBe('Initial Event Type 2');
      expect(result.eventTypeId).toBe(eventType.eventTypeId);
      expect(result.requiredMembers).toBe(true);
      expect(result.optionalMembers).toBe(true);
      expect(result.teams).toBe(false);
      expect(result.teamType).toBe(false);
      expect(result.location).toBe(true);
      expect(result.zoomLink).toBe(false);
      expect(result.shop).toBe(true);
      expect(result.machinery).toBe(true);
      expect(result.workPackage).toBe(true);
      expect(result.questionDocument).toBe(false);
      expect(result.documents).toBe(true);
      expect(result.description).toBe(false);
      expect(result.onlyHeadsOrAboveForEventCreation).toBe(false);
      expect(result.requiresConfirmation).toBe(false);
      expect(result.sendSlackNotifications).toBe(false);
      expect(result.takeAttendance).toBe(false);
    });

    it('fails if attendance is enabled without teams', async () => {
      await expect(
        CalendarService.editEventType(
          eventType.eventTypeId,
          adminUser,
          [calendar.calendarId],
          organization,
          'Initial Event Type',
          true,
          true,
          false, // teams
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          true,
          true,
          false,
          true // takeAttendance
        )
      ).rejects.toThrow(new HttpException(400, 'Event types that take attendance must have teams enabled'));
    });
  });

  describe('Create Event', () => {
    let member: User;
    let otherOrg: Organization;
    let otherOrgUser: User;
    let otherOrgShop: Shop;
    let otherOrgMachinery: Machinery;

    beforeEach(async () => {
      member = await createTestUser(supermanAdmin, orgId);

      otherOrg = await prisma.organization.create({
        data: {
          name: 'Other Org (calendar test)',
          slug: 'other-org-calendar-2',
          description: 'for cross-org negative case',
          applicationLink: '',
          userCreated: { connect: { userId: adminUser.userId } }
        }
      });
      otherOrgUser = await createTestUser(alfred, otherOrg.organizationId);

      // Create additional entities for testing
      otherOrgShop = await CalendarService.createShop(
        otherOrgUser,
        'Other Org Shop',
        'Shop in different organization',
        otherOrg
      );

      const createdOtherOrgMachinery = await CalendarService.createMachinery(otherOrgUser, 'Other Org Machinery', otherOrg);
      otherOrgMachinery = await CalendarService.addMachineryToShop(
        otherOrgUser,
        createdOtherOrgMachinery.machineryId,
        otherOrgShop.shopId,
        1,
        otherOrg
      );
    });

    it('succeeds for admin with valid inputs', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      const result = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Team Sync',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        ),
        organization
      );

      expect(result.title).toBe('Team Sync');
      expect(result.eventTypeId).toBe(eventType.eventTypeId);
      // the submitter is always added as a required member, and the order they come back in isn't defined
      expect(result.requiredMembers.map((user) => user.userId).sort()).toEqual([adminUser.userId, member.userId].sort());
      expect(result.optionalMembers).toHaveLength(1);
      expect(result.optionalMembers[0].userId).toBe(adminUser.userId);
      expect(result.shops).toHaveLength(1);
      expect(result.shops[0].shopId).toBe(shop.shopId);
      expect(result.machinery).toHaveLength(1);
      expect(result.machinery[0].machineryId).toBe(machinery.machineryId);
      expect(result.workPackages).toHaveLength(0);
      expect(result.scheduledTimes).toHaveLength(1);
      expect(result.teamType).toBe(undefined);
      expect(result.approved).toBe(Conflict_Status.NO_CONFLICT);
      expect(result.approvalRequiredFrom).toBe(undefined);
      expect(result.questionDocumentLink).toBe('https://example.com/questions.pdf');
      expect(result.location).toBe('Conference Room A');
      expect(result.zoomLink).toBe('https://zoom.us/j/123456789');
      expect(result.description).toBe('Weekly team synchronization meeting');
    });

    it('fails if eventTypeId does not exist', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Invalid Event Type',
          'non-existent-event-type-id',
          organization,
          [member.userId],
          [],
          [],
          [],
          [],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined // teamTypeId
        )
      ).rejects.toThrow(new NotFoundException('Event Type', 'non-existent-event-type-id'));
    });

    it('fails if organization is invalid', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Wrong Org Event',
          eventType.eventTypeId,
          otherOrg,
          [member.userId],
          [],
          [],
          [shop.shopId],
          [],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined // teamTypeId
        )
      ).rejects.toThrow(new InvalidOrganizationException('Event Type'));
    });

    it('succeeds with minimal inputs', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      const result = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Minimal Event',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        ),
        organization
      );

      expect(result.title).toBe('Minimal Event');
      expect(result.eventTypeId).toBe(eventType.eventTypeId);
      // the submitter is always added as a required member, and the order they come back in isn't defined
      expect(result.requiredMembers.map((user) => user.userId).sort()).toEqual([adminUser.userId, member.userId].sort());
      expect(result.optionalMembers).toHaveLength(1);
      expect(result.optionalMembers[0].userId).toBe(adminUser.userId);
      expect(result.shops).toHaveLength(1);
      expect(result.machinery).toHaveLength(1);
      expect(result.workPackages).toHaveLength(0);
      expect(result.scheduledTimes).toHaveLength(1);
      expect(result.teamType).toBe(undefined);
      expect(result.approved).toBe(Conflict_Status.NO_CONFLICT);
      expect(result.approvalRequiredFrom).toBeUndefined();
      expect(result.questionDocumentLink).toBe('https://example.com/questions.pdf');
      expect(result.location).toBe('Conference Room A');
      expect(result.zoomLink).toBe('https://zoom.us/j/123456789');
      expect(result.description).toBe('Weekly team synchronization meeting');
    });

    it('fails if memberIds are invalid', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Invalid Members',
          eventType.eventTypeId,
          organization,
          ['non-existent-user-id'],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('User', 'non-existent-user-id'));
    });

    it('fails if memberIds belong to a different organization', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Wrong Org Members',
          eventType.eventTypeId,
          organization,
          [otherOrgUser.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('User', otherOrgUser.userId));
    });

    it('fails if shopIds are inputted', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Invalid Shops',
          eventType.eventTypeId,
          organization,
          [adminUser.userId],
          [member.userId],
          [],
          ['non-existent-shop-id'],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('Shop', 'non-existent-shop-id'));
    });

    it('fails if shopIds belong to a different organization', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Wrong Org Shops',
          eventType.eventTypeId,
          organization,
          [adminUser.userId],
          [member.userId],
          [],
          [otherOrgShop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('Shop', otherOrgShop.shopId));
    });

    it('fails if machineryIds belong to a different organization', async () => {
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Wrong Org Machinery',
          eventType.eventTypeId,
          organization,
          [adminUser.userId],
          [member.userId],
          [],
          [shop.shopId],
          [otherOrgMachinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('Machinery', otherOrgMachinery.machineryId));
    });

    it('fails if shopIds are deleted', async () => {
      const deletedShop = await CalendarService.createShop(adminUser, 'Deleted Shop', 'Deleted shop', organization);
      await prisma.shop.update({
        where: { shopId: deletedShop.shopId },
        data: { dateDeleted: new Date() }
      });

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Deleted Shops',
          eventType.eventTypeId,
          organization,
          [adminUser.userId],
          [member.userId],
          [],
          [deletedShop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('Shop', deletedShop.shopId));
    });

    it('fails if machineryIds are deleted', async () => {
      const createdMachinery = await CalendarService.createMachinery(adminUser, 'Deleted Machinery', organization);
      const deletedMachinery = await CalendarService.addMachineryToShop(
        adminUser,
        createdMachinery.machineryId,
        shop.shopId,
        1,
        organization
      );
      await prisma.machinery.update({
        where: { machineryId: deletedMachinery.machineryId },
        data: { dateDeleted: new Date() }
      });

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      await expect(
        CalendarService.createEvent(
          adminUser,
          'Deleted Machinery',
          eventType.eventTypeId,
          organization,
          [adminUser.userId],
          [member.userId],
          [],
          [shop.shopId],
          [deletedMachinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Invalid'
        )
      ).rejects.toThrow(new NotFoundException('Machinery', deletedMachinery.machineryId));
    });
  });

  describe('Get Events', () => {
    it('Succeeds and gets all events', async () => {
      const member = await createTestUser(supermanAdmin, orgId);

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      const event1 = await CalendarService.createEvent(
        adminUser,
        'Team Sync',
        eventType.eventTypeId,
        organization,
        [member.userId],
        [adminUser.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const event2 = await CalendarService.createEvent(
        adminUser,
        'Awesome Meeting',
        eventType.eventTypeId,
        organization,
        [member.userId],
        [adminUser.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const result = await CalendarService.getCalendarViewEvents(
        {
          startPeriod: new Date('2020-10-01T09:00:00Z'),
          endPeriod: new Date('2027-11-01T09:00:00Z'),
          memberIds: [member.userId]
        },
        organization,
        adminUser
      );
      expect(result).toHaveLength(2);
      expect(result.map((e) => e.eventId)).toEqual([event1.eventId, event2.eventId]);
    });

    it('Succeeds and gets all events within a timeframe', async () => {
      const member = await createTestUser(supermanAdmin, orgId);

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      const event1 = await CalendarService.createEvent(
        adminUser,
        'Team Sync',
        eventType.eventTypeId,
        organization,
        [member.userId],
        [adminUser.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const event2 = await CalendarService.createEvent(
        adminUser,
        'Awesome Meeting',
        eventType.eventTypeId,
        organization,
        [member.userId],
        [adminUser.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const scheduleSlots2 = [
        {
          startTime: new Date('2029-10-01T09:00:00Z'),
          endTime: new Date('2029-10-01T10:00:00Z'),
          allDay: false
        }
      ];

      // out of timeframe date
      await CalendarService.createEvent(
        adminUser,
        'Way too far in the future meeting',
        eventType.eventTypeId,
        organization,
        [member.userId],
        [adminUser.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots2,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const result = await CalendarService.getCalendarViewEvents(
        {
          startPeriod: new Date('2025-10-01T09:00:00Z'),
          endPeriod: new Date('2025-11-01T09:00:00Z'),
          memberIds: [member.userId]
        },
        organization,
        adminUser
      );
      expect(result).toHaveLength(2);
      expect(result.map((e) => e.eventId)).toEqual([event1.eventId, event2.eventId]);
    });

    it('Succeeds and gets all events with matching members', async () => {
      const member = await createTestUser(supermanAdmin, orgId);
      const member2 = await createTestUser(wonderwomanGuest, orgId);

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      const event1 = await CalendarService.createEvent(
        adminUser,
        'Team Sync',
        eventType.eventTypeId,
        organization,
        [adminUser.userId],
        [member.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      await CalendarService.createEvent(
        adminUser,
        'Awesome Meeting',
        eventType.eventTypeId,
        organization,
        [adminUser.userId],
        [member2.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const scheduleSlots2 = [
        {
          startTime: new Date('2029-10-01T09:00:00Z'),
          endTime: new Date('2029-10-01T10:00:00Z'),
          allDay: false
        }
      ];

      // out of timeframe date
      await CalendarService.createEvent(
        adminUser,
        'Way too far in the future meeting',
        eventType.eventTypeId,
        organization,
        [adminUser.userId],
        [member2.userId],
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        scheduleSlots2,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        'https://example.com/questions.pdf',
        'Conference Room A',
        'https://zoom.us/j/123456789',
        'Weekly team synchronization meeting'
      );

      const result = await CalendarService.getCalendarViewEvents(
        {
          startPeriod: new Date('2020-10-01T09:00:00Z'),
          endPeriod: new Date('2027-11-01T09:00:00Z'),
          memberIds: [member.userId]
        },
        organization,
        adminUser
      );
      expect(result).toHaveLength(1);
      expect(result[0].eventId).toBe(event1.eventId);
    });
  });

  it('fails if memberIds do not exist', async () => {
    await expect(
      CalendarService.getCalendarViewEvents(
        {
          startPeriod: new Date('2020-10-01T09:00:00Z'),
          endPeriod: new Date('2027-11-01T09:00:00Z'),
          memberIds: ['fakeId']
        },
        organization,
        adminUser
      )
    ).rejects.toThrow(new NotFoundException('User', 'fakeId'));
  });

  it('fails if eventTypeIds do not exist', async () => {
    await expect(
      CalendarService.getCalendarViewEvents(
        {
          startPeriod: new Date('2020-10-01T09:00:00Z'),
          endPeriod: new Date('2027-11-01T09:00:00Z'),
          eventTypeIds: ['fakeId']
        },
        organization,
        adminUser
      )
    ).rejects.toThrow(new NotFoundException('Event Type', 'fakeId'));
  });

  it('fails if eventIds do not exist', async () => {
    await expect(
      CalendarService.getCalendarViewEvents(
        { startPeriod: new Date('2020-10-01T09:00:00Z'), endPeriod: new Date('2027-11-01T09:00:00Z'), eventIds: ['fakeId'] },
        organization,
        adminUser
      )
    ).rejects.toThrow(new NotFoundException('Event', 'fakeId'));
  });

  it('fails if calendarIds do not exist', async () => {
    await expect(
      CalendarService.getCalendarViewEvents(
        {
          startPeriod: new Date('2020-10-01T09:00:00Z'),
          endPeriod: new Date('2027-11-01T09:00:00Z'),
          calendarIds: ['fakeId']
        },
        organization,
        adminUser
      )
    ).rejects.toThrow(new NotFoundException('Calendar', 'fakeId'));
  });

  it('fails if teamIds do not exist', async () => {
    await expect(
      CalendarService.getCalendarViewEvents(
        { startPeriod: new Date('2020-10-01T09:00:00Z'), endPeriod: new Date('2027-11-01T09:00:00Z'), teamIds: ['fakeId'] },
        organization,
        adminUser
      )
    ).rejects.toThrow(new NotFoundException('Team', 'fakeId'));
  });

  describe('Delete Machinery', () => {
    let machineryToDelete: Machinery;
    let anotherShop: Shop;

    beforeEach(async () => {
      const createdMachinery = await CalendarService.createMachinery(adminUser, 'Deletable Machinery', organization);
      machineryToDelete = await CalendarService.addMachineryToShop(
        adminUser,
        createdMachinery.machineryId,
        shop.shopId,
        2,
        organization
      );

      anotherShop = await CalendarService.createShop(
        adminUser,
        'Secondary Shop',
        'Another shop for deletion test',
        organization
      );

      await prisma.shop_Machinery.create({
        data: {
          shopId: anotherShop.shopId,
          machineryId: machineryToDelete.machineryId,
          quantity: 1
        }
      });
    });

    it('fails if user is not an admin', async () => {
      const guest = await createTestUser(wonderwomanGuest, orgId);
      await expect(CalendarService.deleteMachinery(guest, machineryToDelete.machineryId, organization)).rejects.toThrow(
        new AccessDeniedAdminOnlyException('delete machinery')
      );
    });

    it('fails if machinery does not exist', async () => {
      await expect(CalendarService.deleteMachinery(adminUser, 'non-existent-id', organization)).rejects.toThrow(
        new NotFoundException('Machinery', 'non-existent-id')
      );
    });

    it('fails if machinery is already deleted', async () => {
      await prisma.machinery.update({
        where: { machineryId: machineryToDelete.machineryId },
        data: { dateDeleted: new Date() }
      });

      await expect(CalendarService.deleteMachinery(adminUser, machineryToDelete.machineryId, organization)).rejects.toThrow(
        new NotFoundException('Machinery', machineryToDelete.machineryId)
      );
    });

    it('succeeds for admin and soft deletes machinery and shopMachinery rows', async () => {
      const bridgeBefore = await prisma.shop_Machinery.count({
        where: { machineryId: machineryToDelete.machineryId }
      });
      expect(bridgeBefore).toBeGreaterThan(0);

      const deleted = await CalendarService.deleteMachinery(adminUser, machineryToDelete.machineryId, organization);

      const row = await prisma.machinery.findUnique({ where: { machineryId: machineryToDelete.machineryId } });
      expect(row?.dateDeleted).not.toBeNull();
      expect(row?.userDeletedId).toBe(adminUser.userId);

      expect(deleted.machineryId).toBe(machineryToDelete.machineryId);
      expect(deleted.name).toBe(machineryToDelete.name);

      const bridgeAfter = await prisma.shop_Machinery.count({
        where: { machineryId: machineryToDelete.machineryId }
      });
      expect(bridgeAfter).toBe(0);
    });
  });

  describe('Edit Event', () => {
    let event: EventDetail;
    let member: User;
    let scheduleSlots: ScheduleSlotCreateArgs[];

    beforeEach(async () => {
      member = await createTestUser(supermanAdmin, orgId);
      scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      event = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Original Event',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        ),
        organization
      );
    });

    it('fails if event does not exist', async () => {
      await expect(
        CalendarService.editEvent(
          adminUser,
          'non-existent-id',
          'Updated Title',
          organization,
          [adminUser.userId],
          [member.userId],
          Event_Status.UNCONFIRMED,
          [],
          [],
          [],
          [],
          [],
          []
        )
      ).rejects.toThrow(new NotFoundException('Event', 'non-existent-id'));
    });

    it('fails if event is already deleted', async () => {
      await prisma.event.update({
        where: { eventId: event.eventId },
        data: { dateDeleted: new Date() }
      });

      await expect(
        CalendarService.editEvent(
          adminUser,
          event.eventId,
          'Updated Title',
          organization,
          [adminUser.userId],
          [member.userId],
          Event_Status.UNCONFIRMED,
          [],
          [],
          [],
          [],
          [],
          []
        )
      ).rejects.toThrow(new DeletedException('Event', event.eventId));
    });

    it('fails if memberIds are invalid', async () => {
      await expect(
        CalendarService.editEvent(
          adminUser,
          event.eventId,
          'Updated Title',
          organization,
          ['non-existent-user-id'],
          [adminUser.userId],
          Event_Status.UNCONFIRMED,
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          [],
          [], // notificationChannelIds
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        )
      ).rejects.toThrow(new NotFoundException('User', 'non-existent-user-id'));
    });

    it('fails if shopIds are invalid', async () => {
      await expect(
        CalendarService.editEvent(
          adminUser,
          event.eventId,
          'Updated Title',
          organization,
          [adminUser.userId],
          [member.userId],
          Event_Status.UNCONFIRMED,
          [],
          ['non-existent-shop-id'],
          [machinery.machineryId],
          [],
          [],
          [], // notificationChannelIds
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        )
      ).rejects.toThrow(new NotFoundException('Shop', 'non-existent-shop-id'));
    });

    it('fails if shopIds are deleted', async () => {
      const deletedShop = await CalendarService.createShop(adminUser, 'Deleted Shop', 'Deleted', organization);
      await prisma.shop.update({
        where: { shopId: deletedShop.shopId },
        data: { dateDeleted: new Date() }
      });

      await expect(
        CalendarService.editEvent(
          adminUser,
          event.eventId,
          'Updated Title',
          organization,
          [adminUser.userId],
          [member.userId],
          Event_Status.UNCONFIRMED,
          [],
          [deletedShop.shopId],
          [machinery.machineryId],
          [],
          [],
          [], // notificationChannelIds
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        )
      ).rejects.toThrow(new NotFoundException('Shop', deletedShop.shopId));
    });

    it('fails if machineryIds are invalid', async () => {
      await expect(
        CalendarService.editEvent(
          adminUser,
          event.eventId,
          'Updated Title',
          organization,
          [adminUser.userId],
          [member.userId],
          Event_Status.UNCONFIRMED,
          [],
          [shop.shopId],
          ['non-existent-machinery-id'],
          [],
          [],
          [], // notificationChannelIds
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        )
      ).rejects.toThrow(new NotFoundException('Machinery', 'non-existent-machinery-id'));
    });

    it('fails if machineryIds are deleted', async () => {
      const deletedMachinery = await CalendarService.createMachinery(adminUser, 'Deleted Machinery', organization);
      await prisma.machinery.update({
        where: { machineryId: deletedMachinery.machineryId },
        data: { dateDeleted: new Date() }
      });

      await expect(
        CalendarService.editEvent(
          adminUser,
          event.eventId,
          'Updated Title',
          organization,
          [adminUser.userId],
          [member.userId],
          Event_Status.UNCONFIRMED,
          [],
          [shop.shopId],
          [deletedMachinery.machineryId],
          [],
          [],
          [], // notificationChannelIds
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Weekly team synchronization meeting'
        )
      ).rejects.toThrow(new NotFoundException('Machinery', deletedMachinery.machineryId));
    });

    it('succeeds for admin and updates event', async () => {
      const newMember = await createTestUser(alfred, orgId);

      await CalendarService.editEvent(
        adminUser,
        event.eventId,
        'Updated Event Title',
        organization,
        [newMember.userId],
        [adminUser.userId],
        Event_Status.UNCONFIRMED,
        [],
        [shop.shopId],
        [machinery.machineryId],
        [],
        [],
        [], // notificationChannelIds
        undefined,
        'https://updated.com/questions.pdf',
        'Updated Location',
        'https://zoom.us/updated',
        'Updated description'
      );
      const result = await getEventDetail(adminUser, event.eventId, organization);

      expect(result.eventId).toBe(event.eventId);
      expect(result.title).toBe('Updated Event Title');
      // the submitter is always added as a required member, and the order they come back in isn't defined
      expect(result.requiredMembers.map((user) => user.userId).sort()).toEqual([adminUser.userId, newMember.userId].sort());
      expect(result.optionalMembers).toHaveLength(1);
      expect(result.optionalMembers[0].userId).toBe(adminUser.userId);
      expect(result.documents).toEqual([]);
      expect(result.approved).toBe(Conflict_Status.NO_CONFLICT);
      expect(result.approvalRequiredFrom).toBe(undefined);
      expect(result.questionDocumentLink).toBe('https://updated.com/questions.pdf');
      expect(result.location).toBe('Updated Location');
      expect(result.zoomLink).toBe('https://zoom.us/updated');
      expect(result.description).toBe('Updated description');
    });
  });

  describe('Delete Event', () => {
    let event: EventDetail;
    let member: User;

    beforeEach(async () => {
      member = await createTestUser(wonderwomanGuest, orgId);
      const scheduleSlots: ScheduleSlotCreateArgs[] = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        }
      ];

      event = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Event to Delete',
          eventType.eventTypeId,
          organization,
          [adminUser.userId],
          [member.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          'https://updated.com/questions.pdf',
          'Updated Location',
          undefined,
          'Updated description'
        ),
        organization
      );
    });

    it('fails if user is not an admin', async () => {
      await expect(CalendarService.deleteEvent(member, event.eventId, organization)).rejects.toThrow(
        new AccessDeniedException('Only admins can delete events!')
      );
    });

    it('fails if event does not exist', async () => {
      await expect(CalendarService.deleteEvent(adminUser, 'non-existent-id', organization)).rejects.toThrow(
        new NotFoundException('Event', 'non-existent-id')
      );
    });

    it('fails if event is already deleted', async () => {
      await prisma.event.update({
        where: { eventId: event.eventId },
        data: { dateDeleted: new Date() }
      });

      await expect(CalendarService.deleteEvent(adminUser, event.eventId, organization)).rejects.toThrow(
        new DeletedException('Event', event.eventId)
      );
    });

    it('succeeds for admin and soft deletes event', async () => {
      await CalendarService.deleteEvent(adminUser, event.eventId, organization);

      const deletedEvent = await prisma.event.findUnique({
        where: { eventId: event.eventId }
      });
      expect(deletedEvent?.dateDeleted).not.toBeNull();
      expect(deletedEvent?.userDeletedId).toBe(adminUser.userId);
    });
  });

  describe('Delete EventType', () => {
    let eventTypeToDelete: EventType;

    beforeEach(async () => {
      eventTypeToDelete = await CalendarService.createEventType(
        adminUser,
        'EventType to Delete',
        [calendar.calendarId],
        organization,
        true,
        true,
        true,
        false,
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
        false,
        false
      );
    });

    it('fails if user is not an admin', async () => {
      const guest = await createTestUser(wonderwomanGuest, orgId);
      await expect(CalendarService.deleteEventType(guest, eventTypeToDelete.eventTypeId, organization)).rejects.toThrow(
        new AccessDeniedException('Only admins can delete event types!')
      );
    });

    it('fails if event type does not exist', async () => {
      await expect(CalendarService.deleteEventType(adminUser, 'non-existent-id', organization)).rejects.toThrow(
        new NotFoundException('Event Type', 'non-existent-id')
      );
    });

    it('fails if event type is already deleted', async () => {
      await prisma.event_Type.update({
        where: { eventTypeId: eventTypeToDelete.eventTypeId },
        data: { dateDeleted: new Date() }
      });

      await expect(CalendarService.deleteEventType(adminUser, eventTypeToDelete.eventTypeId, organization)).rejects.toThrow(
        new DeletedException('Event Type', eventTypeToDelete.eventTypeId)
      );
    });

    it('fails if event type belongs to different organization', async () => {
      const otherOrg = await prisma.organization.create({
        data: {
          name: 'Other Org (calendar test)',
          slug: 'other-org-calendar-3',
          description: 'for cross-org negative case',
          applicationLink: '',
          userCreated: { connect: { userId: adminUser.userId } }
        }
      });
      const AdminInOtherOrg = await createTestUser(alfred, otherOrg.organizationId);

      const otherOrgEventType = await CalendarService.createEventType(
        AdminInOtherOrg,
        'Other Org Event Type',
        [],
        otherOrg,
        true,
        true,
        true,
        false,
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
        false,
        false
      );

      await expect(CalendarService.deleteEventType(adminUser, otherOrgEventType.eventTypeId, organization)).rejects.toThrow(
        new InvalidOrganizationException('Event Type')
      );
    });

    it('succeeds for admin and soft deletes event type', async () => {
      const result = await CalendarService.deleteEventType(adminUser, eventTypeToDelete.eventTypeId, organization);

      expect(result.eventTypeId).toBe(eventTypeToDelete.eventTypeId);
      expect(result.name).toBe('EventType to Delete');

      const deletedEventType = await prisma.event_Type.findUnique({
        where: { eventTypeId: eventTypeToDelete.eventTypeId }
      });
      expect(deletedEventType?.dateDeleted).not.toBeNull();
      expect(deletedEventType?.userDeletedId).toBe(adminUser.userId);
    });
  });

  describe('Multiple Schedule Slots', () => {
    it('succeeds creating event with multiple schedule slots', async () => {
      const member = await createTestUser(supermanAdmin, orgId);
      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2025-10-14T09:00:00Z'),
          endTime: new Date('2025-10-14T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2025-10-15T09:00:00Z'),
          endTime: new Date('2025-10-15T10:00:00Z'),
          allDay: false
        }
      ];

      const result = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Multi-Slot Event',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined,
          [],
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Event with multiple slots'
        ),
        organization
      );

      expect(result.title).toBe('Multi-Slot Event');
      expect(result.scheduledTimes).toHaveLength(3);
    });
  });

  describe('Edit Schedule Slot', () => {
    let event: EventDetail;
    let member: User;
    let headUser: User;

    beforeEach(async () => {
      member = await createTestUser(supermanAdmin, orgId);
      headUser = await createTestUser(greenlanternHead, orgId);

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2025-10-14T09:00:00Z'),
          endTime: new Date('2025-10-14T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2025-10-15T09:00:00Z'),
          endTime: new Date('2025-10-15T10:00:00Z'),
          allDay: false
        }
      ];

      event = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Event for Slot Editing',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined,
          [],
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Testing slot editing'
        ),
        organization
      );
    });

    it('fails if schedule slot does not exist', async () => {
      await expect(
        CalendarService.editScheduleSlot(
          adminUser,
          'non-existent-slot-id',
          new Date('2025-10-13T11:00:00Z'),
          new Date('2025-10-13T12:00:00Z'),
          false,
          false,
          organization
        )
      ).rejects.toThrow(new NotFoundException('Schedule Slot', 'non-existent-slot-id'));
    });

    it('fails if event is deleted', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      await prisma.event.update({
        where: { eventId: event.eventId },
        data: { dateDeleted: new Date() }
      });

      await expect(
        CalendarService.editScheduleSlot(
          adminUser,
          slotId,
          new Date('2025-10-13T11:00:00Z'),
          new Date('2025-10-13T12:00:00Z'),
          false,
          false,
          organization
        )
      ).rejects.toThrow(new DeletedException('Event', event.eventId));
    });

    it('fails if user is not head and not event creator', async () => {
      const guest = await createTestUser(wonderwomanGuest, orgId);
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      await expect(
        CalendarService.editScheduleSlot(
          guest,
          slotId,
          new Date('2025-10-13T11:00:00Z'),
          new Date('2025-10-13T12:00:00Z'),
          false,
          false,
          organization
        )
      ).rejects.toThrow(
        new AccessDeniedException('Only admins, heads, or the event creator can edit the times of an event!')
      );
    });

    it('succeeds for head user', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      const newStartTime = new Date('2025-10-13T11:00:00Z');
      const newEndTime = new Date('2025-10-13T12:00:00Z');

      await CalendarService.editScheduleSlot(headUser, slotId, newStartTime, newEndTime, false, false, organization);
      const result = await getEventDetail(adminUser, event.eventId, organization);

      expect(result.eventId).toBe(event.eventId);
      const updatedSlot = result.scheduledTimes.find((s) => s.scheduleSlotId === slotId);
      expect(updatedSlot?.startTime).toEqual(newStartTime);
      expect(updatedSlot?.endTime).toEqual(newEndTime);
    });

    it('succeeds for event creator', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      const newStartTime = new Date('2025-10-13T14:00:00Z');
      const newEndTime = new Date('2025-10-13T15:00:00Z');

      await CalendarService.editScheduleSlot(adminUser, slotId, newStartTime, newEndTime, false, false, organization);
      const result = await getEventDetail(adminUser, event.eventId, organization);

      expect(result.eventId).toBe(event.eventId);
      const updatedSlot = result.scheduledTimes.find((s) => s.scheduleSlotId === slotId);
      expect(updatedSlot?.startTime).toEqual(newStartTime);
      expect(updatedSlot?.endTime).toEqual(newEndTime);
    });

    it('succeeds and updates only the specified slot when editAllInSeries is false', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      const newStartTime = new Date('2025-10-13T14:00:00Z');
      const newEndTime = new Date('2025-10-13T15:00:00Z');

      await CalendarService.editScheduleSlot(adminUser, slotId, newStartTime, newEndTime, false, false, organization);
      const result = await getEventDetail(adminUser, event.eventId, organization);

      // The edited slot should have the new times
      const editedSlot = result.scheduledTimes.find((s) => s.scheduleSlotId === slotId);
      expect(editedSlot?.startTime).toEqual(newStartTime);
      expect(editedSlot?.endTime).toEqual(newEndTime);

      // Other slots should remain unchanged (still at 9:00-10:00 UTC)
      const otherSlots = result.scheduledTimes.filter((s) => s.scheduleSlotId !== slotId);
      for (const slot of otherSlots) {
        expect(slot.startTime.getUTCHours()).toBe(9);
        expect(slot.endTime.getUTCHours()).toBe(10);
      }
    });

    it('succeeds and updates all matching slots when editAllInSeries is true', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      const newStartTime = new Date('2025-10-13T14:00:00Z');
      const newEndTime = new Date('2025-10-13T15:00:00Z');

      await CalendarService.editScheduleSlot(
        adminUser,
        slotId,
        newStartTime,
        newEndTime,
        false,
        true, // editAllInSeries
        organization
      );
      const result = await getEventDetail(adminUser, event.eventId, organization);

      // All slots should have the same time-of-day (14:00-15:00 UTC)
      for (const slot of result.scheduledTimes) {
        expect(slot.startTime.getUTCHours()).toBe(14);
        expect(slot.endTime.getUTCHours()).toBe(15);
      }
    });

    it('succeeds and updates allDay property', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      const newStartTime = new Date('2025-10-13T00:00:00Z');
      const newEndTime = new Date('2025-10-13T23:59:59Z');

      await CalendarService.editScheduleSlot(
        adminUser,
        slotId,
        newStartTime,
        newEndTime,
        true, // allDay
        false,
        organization
      );
      const result = await getEventDetail(adminUser, event.eventId, organization);

      const updatedSlot = result.scheduledTimes.find((s) => s.scheduleSlotId === slotId);
      expect(updatedSlot?.allDay).toBe(true);
    });
  });

  describe('Delete Schedule Slot', () => {
    let event: EventDetail;
    let member: User;

    beforeEach(async () => {
      member = await createTestUser(supermanAdmin, orgId);

      const scheduleSlots = [
        {
          startTime: new Date('2025-10-13T09:00:00Z'),
          endTime: new Date('2025-10-13T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2025-10-14T09:00:00Z'),
          endTime: new Date('2025-10-14T10:00:00Z'),
          allDay: false
        }
      ];

      event = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Event for Slot Deletion',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined,
          [],
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Testing slot deletion'
        ),
        organization
      );
    });

    it('fails if schedule slot does not exist', async () => {
      await expect(CalendarService.deleteScheduleSlot(adminUser, 'non-existent-slot-id', organization)).rejects.toThrow(
        new NotFoundException('Schedule Slot', 'non-existent-slot-id')
      );
    });

    it('fails if event is deleted', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      await prisma.event.update({
        where: { eventId: event.eventId },
        data: { dateDeleted: new Date() }
      });

      await expect(CalendarService.deleteScheduleSlot(adminUser, slotId, organization)).rejects.toThrow(
        new DeletedException('Event', event.eventId)
      );
    });

    it('fails if user is not admin and not event creator', async () => {
      const guest = await createTestUser(wonderwomanGuest, orgId);
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      await expect(CalendarService.deleteScheduleSlot(guest, slotId, organization)).rejects.toThrow(
        new AccessDeniedException('Only admins or the event creator can delete schedule slots!')
      );
    });

    it('succeeds for admin and removes the slot', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      const initialSlotCount = event.scheduledTimes.length;

      await CalendarService.deleteScheduleSlot(adminUser, slotId, organization);
      const result = await getEventDetail(adminUser, event.eventId, organization);

      expect(result.eventId).toBe(event.eventId);
      expect(result.scheduledTimes).toHaveLength(initialSlotCount - 1);
      expect(result.scheduledTimes.find((s) => s.scheduleSlotId === slotId)).toBeUndefined();
    });

    it('succeeds for event creator and removes the slot', async () => {
      const slotId = event.scheduledTimes[1].scheduleSlotId;

      await CalendarService.deleteScheduleSlot(adminUser, slotId, organization);
      const result = await getEventDetail(adminUser, event.eventId, organization);

      expect(result.scheduledTimes).toHaveLength(1);
      expect(result.scheduledTimes.find((s) => s.scheduleSlotId === slotId)).toBeUndefined();
    });

    it('deletes entire event when removing the last slot', async () => {
      // First delete one slot
      const firstSlotId = event.scheduledTimes[0].scheduleSlotId;
      await CalendarService.deleteScheduleSlot(adminUser, firstSlotId, organization);

      // Now delete the last slot - should delete the entire event
      const lastSlotId = event.scheduledTimes[1].scheduleSlotId;
      await CalendarService.deleteScheduleSlot(adminUser, lastSlotId, organization);

      // The event should be soft deleted
      const deletedEvent = await prisma.event.findUnique({
        where: { eventId: event.eventId }
      });
      expect(deletedEvent?.dateDeleted).not.toBeNull();
    });
  });

  describe('Preview Schedule Slot Recurring Edits', () => {
    let event: EventDetail;
    let member: User;
    let headUser: User;

    beforeEach(async () => {
      member = await createTestUser(supermanAdmin, orgId);
      headUser = await createTestUser(greenlanternHead, orgId);

      // Create event with slots at the same time on different days (using future dates)
      const scheduleSlots = [
        {
          startTime: new Date('2027-10-13T09:00:00Z'),
          endTime: new Date('2027-10-13T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2027-10-14T09:00:00Z'),
          endTime: new Date('2027-10-14T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2027-10-15T09:00:00Z'),
          endTime: new Date('2027-10-15T10:00:00Z'),
          allDay: false
        },
        {
          startTime: new Date('2027-10-16T14:00:00Z'), // Different time
          endTime: new Date('2027-10-16T15:00:00Z'),
          allDay: false
        }
      ];

      event = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Event for Preview Testing',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [adminUser.userId],
          [],
          [shop.shopId],
          [machinery.machineryId],
          [],
          scheduleSlots,
          undefined,
          [],
          undefined,
          'https://example.com/questions.pdf',
          'Conference Room A',
          'https://zoom.us/j/123456789',
          'Testing preview'
        ),
        organization
      );
    });

    it('fails if schedule slot does not exist', async () => {
      await expect(
        CalendarService.previewScheduleSlotRecurringEdits(adminUser, 'non-existent-slot-id', organization)
      ).rejects.toThrow(new NotFoundException('Schedule Slot', 'non-existent-slot-id'));
    });

    it('fails if event is deleted', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;
      await prisma.event.update({
        where: { eventId: event.eventId },
        data: { dateDeleted: new Date() }
      });

      await expect(CalendarService.previewScheduleSlotRecurringEdits(adminUser, slotId, organization)).rejects.toThrow(
        new DeletedException('Event', event.eventId)
      );
    });

    it('fails if user is not head and not event creator', async () => {
      const guest = await createTestUser(wonderwomanGuest, orgId);
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      await expect(CalendarService.previewScheduleSlotRecurringEdits(guest, slotId, organization)).rejects.toThrow(
        new AccessDeniedException(
          'Only admins, heads, or the event creator can see how editing this schedule slot will affect the event.'
        )
      );
    });

    it('succeeds for head user', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      const result = await CalendarService.previewScheduleSlotRecurringEdits(headUser, slotId, organization);

      // Should return 2 other slots with matching time (excludes current slot and different-time slot)
      expect(result.length).toBe(2);
    });

    it('succeeds for event creator', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      const result = await CalendarService.previewScheduleSlotRecurringEdits(adminUser, slotId, organization);

      expect(result.length).toBe(2);
    });

    it('returns only slots with matching time-of-day pattern', async () => {
      // Use the first slot (9:00-10:00 UTC)
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      const result = await CalendarService.previewScheduleSlotRecurringEdits(adminUser, slotId, organization);

      // Should return 2 slots (the other 9:00-10:00 slots, excluding the selected one)
      // Should NOT include the 14:00-15:00 slot
      expect(result.length).toBe(2);
      for (const slot of result) {
        expect(slot.startTime.getUTCHours()).toBe(9);
        expect(slot.endTime.getUTCHours()).toBe(10);
      }
    });

    it('returns empty array for slot with unique time', async () => {
      // Use the 14:00-15:00 UTC slot (unique time)
      const uniqueSlot = event.scheduledTimes.find((s) => s.startTime.getUTCHours() === 14);
      expect(uniqueSlot).toBeDefined();

      const result = await CalendarService.previewScheduleSlotRecurringEdits(
        adminUser,
        uniqueSlot!.scheduleSlotId,
        organization
      );

      // Should return empty array since no other slots match
      expect(result).toHaveLength(0);
    });

    it('excludes the current slot from results', async () => {
      const slotId = event.scheduledTimes[0].scheduleSlotId;

      const result = await CalendarService.previewScheduleSlotRecurringEdits(adminUser, slotId, organization);

      // The current slot should NOT be in the results
      expect(result.find((s) => s.scheduleSlotId === slotId)).toBeUndefined();
    });
  });

  describe('remindUnconfirmed', () => {
    let member: User;
    let event: EventDetail;

    beforeEach(async () => {
      member = await createTestUser(wonderwomanGuest, orgId);
      const scheduleSlots: ScheduleSlotCreateArgs[] = [
        { startTime: new Date('2025-10-13T09:00:00Z'), endTime: new Date('2025-10-13T10:00:00Z'), allDay: false }
      ];
      event = await getCreatedEvent(
        adminUser,
        CalendarService.createEvent(
          adminUser,
          'Test Event',
          eventType.eventTypeId,
          organization,
          [member.userId],
          [],
          [],
          [],
          [],
          [],
          scheduleSlots,
          undefined, // initialDateScheduled
          [], // notificationChannelIds
          undefined, // teamTypeId
          undefined, // questionDocumentLink
          'Conference Room A', // location
          undefined, // zoomLink
          undefined // description
        ),
        organization
      );
    });

    it('fails if event does not exist', async () => {
      await expect(CalendarService.remindUnconfirmed('non-existent-id', adminUser, organization)).rejects.toThrow(
        new NotFoundException('Event', 'non-existent-id')
      );
    });

    it('fails if event is already deleted', async () => {
      await prisma.event.update({ where: { eventId: event.eventId }, data: { dateDeleted: new Date() } });
      await expect(CalendarService.remindUnconfirmed(event.eventId, adminUser, organization)).rejects.toThrow(
        new DeletedException('Event', event.eventId)
      );
    });

    it('fails if submitter is not the creator', async () => {
      await expect(CalendarService.remindUnconfirmed(event.eventId, member, organization)).rejects.toThrow(
        new AccessDeniedException('Only the creator or an admin can send reminders for unconfirmed events')
      );
    });

    it('succeeds and sends reminders to unconfirmed members', async () => {
      await expect(CalendarService.remindUnconfirmed(event.eventId, adminUser, organization)).resolves.toBeUndefined();
    });

    it('succeeds when all members have already confirmed', async () => {
      // pre-confirm the member so there are no unconfirmed recipients
      await prisma.event.update({
        where: { eventId: event.eventId },
        data: { confirmedMembers: { connect: { userId: member.userId } } }
      });
      await expect(CalendarService.remindUnconfirmed(event.eventId, adminUser, organization)).resolves.toBeUndefined();
    });
  });

  describe('Lead calendar', () => {
    let leadType: EventType;
    let leadEventId: string;
    let member: User;
    let leadership: User;
    const slots = [
      { startTime: new Date('2026-10-13T09:00:00Z'), endTime: new Date('2026-10-13T10:00:00Z'), allDay: false }
    ];
    const period = { startPeriod: new Date('2026-10-01T00:00:00Z'), endPeriod: new Date('2026-11-01T00:00:00Z') };

    // every field off but members, location, and description, so events only need a title, slots, and a location
    const createType = (name: string, calendarIds: string[], sendSlackNotifications = false) =>
      CalendarService.createEventType(
        adminUser,
        name,
        calendarIds,
        organization,
        true, // requiredMembers
        true, // optionalMembers
        false, // teams
        false, // teamType
        true, // location
        false, // zoomLink
        false, // shop
        false, // machinery
        false, // workPackage
        false, // questionDocument
        false, // documents
        true, // description
        false, // onlyHeadsOrAbove
        false, // requiresConfirmation
        sendSlackNotifications,
        false // takeAttendance
      );

    const createEventOfType = (submitter: User, typeId: string, requiredMemberIds: string[] = []) =>
      CalendarService.createEvent(
        submitter,
        'Leads Sync',
        typeId,
        organization,
        requiredMemberIds,
        [],
        [],
        [],
        [],
        [],
        slots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        undefined, // questionDocumentLink
        'Bay',
        undefined, // zoomLink
        'Secret plans'
      );

    beforeEach(async () => {
      member = await createTestUser(robinMember, orgId);
      leadership = await createTestUser(aquamanLeadership, orgId);
      const leadCalendar = await prisma.calendar.create({
        data: {
          name: 'Lead',
          description: 'Leads only',
          colorHexCode: '#607d8b',
          isLeadCalendar: true,
          userCreatedId: adminUser.userId,
          organizationId: orgId
        }
      });
      leadType = await createType('Lead Meeting', [leadCalendar.calendarId]);
      ({ eventId: leadEventId } = await createEventOfType(adminUser, leadType.eventTypeId));
    });

    it('derives isOnLeadCalendar from the calendars', async () => {
      expect(leadType.isOnLeadCalendar).toBe(true);
      expect(eventType.isOnLeadCalendar).toBe(false);
    });

    it('only allows one lead calendar at a time', async () => {
      const onlyOne = new HttpException(409, 'Only one lead calendar is allowed, and Lead already is one');
      await expect(
        CalendarService.createCalendar(adminUser, 'Lead 2', 'Also leads', '#000000', false, true, organization)
      ).rejects.toThrow(onlyOne);

      const other = await CalendarService.createCalendar(
        adminUser,
        'Other',
        'Regular calendar',
        '#000000',
        false,
        false,
        organization
      );
      await expect(
        CalendarService.editCalendar(
          adminUser,
          other.calendarId,
          'Other',
          'Regular calendar',
          '#000000',
          false,
          true,
          organization
        )
      ).rejects.toThrow(onlyOne);

      // the existing lead calendar can still be edited
      const lead = await prisma.calendar.findFirstOrThrow({ where: { organizationId: orgId, isLeadCalendar: true } });
      const edited = await CalendarService.editCalendar(
        adminUser,
        lead.calendarId,
        'Lead',
        'Leads only, renamed',
        '#607d8b',
        false,
        true,
        organization
      );
      expect(edited.isLeadCalendar).toBe(true);
    });

    it("won't let a calendar be both the new member calendar and the lead calendar", async () => {
      const both = new HttpException(400, "A calendar can't be both the new member calendar and the lead calendar");
      await expect(
        CalendarService.createCalendar(adminUser, 'Both', 'New members and leads', '#000000', true, true, organization)
      ).rejects.toThrow(both);

      const lead = await prisma.calendar.findFirstOrThrow({ where: { organizationId: orgId, isLeadCalendar: true } });
      await expect(
        CalendarService.editCalendar(adminUser, lead.calendarId, 'Lead', 'Leads only', '#607d8b', true, true, organization)
      ).rejects.toThrow(both);
    });

    it('only pings invited leads on lead events, never @channel', async () => {
      const lead = await prisma.calendar.findFirstOrThrow({ where: { organizationId: orgId, isLeadCalendar: true } });
      const slackType = await createType('Lead Slack Meeting', [lead.calendarId], true);
      const notifySpy = vi.spyOn(slackUtils, 'sendSlackEventNotifications').mockResolvedValue([]);

      await CalendarService.createEvent(
        adminUser,
        'Leads Sync',
        slackType.eventTypeId,
        organization,
        [],
        [],
        [],
        [],
        [],
        [],
        slots,
        undefined, // initialDateScheduled
        [], // notificationChannelIds
        undefined, // teamTypeId
        undefined, // questionDocumentLink
        'Bay',
        undefined, // zoomLink
        'Secret plans',
        SlackMentionType.CHANNEL
      );

      expect(notifySpy).toHaveBeenCalledTimes(1);
      expect(notifySpy.mock.calls[0][5]).toMatchObject({ mention: SlackMentionType.USER });
      notifySpy.mockRestore();
    });

    it('hides lead events from members in the calendar view and shows them to leadership', async () => {
      const memberEvents = await CalendarService.getCalendarViewEvents(period, organization, member);
      expect(memberEvents.map((event) => event.eventId)).not.toContain(leadEventId);

      const leadershipEvents = await CalendarService.getCalendarViewEvents(period, organization, leadership);
      expect(leadershipEvents.map((event) => event.eventId)).toContain(leadEventId);
    });

    it('does not let a member fetch a lead event by id', async () => {
      await expect(CalendarService.getSingleEvent(member, leadEventId, organization)).rejects.toThrow(
        new NotFoundException('Event', leadEventId)
      );
      await expect(CalendarService.getSingleEvent(leadership, leadEventId, organization)).resolves.toBeTruthy();
    });

    it('hides lead event types and calendars from members', async () => {
      const memberTypes = await CalendarService.getAllEventTypes(member, organization);
      expect(memberTypes.map((type) => type.eventTypeId)).not.toContain(leadType.eventTypeId);
      const memberCalendars = await CalendarService.getAllCalendars(member, organization);
      expect(memberCalendars.some((cal) => cal.isLeadCalendar)).toBe(false);

      const leadershipTypes = await CalendarService.getAllEventTypes(leadership, organization);
      expect(leadershipTypes.map((type) => type.eventTypeId)).toContain(leadType.eventTypeId);
    });

    it('only lets admins create lead events', async () => {
      await expect(createEventOfType(member, leadType.eventTypeId)).rejects.toThrow(AccessDeniedAdminOnlyException);
      await expect(createEventOfType(leadership, leadType.eventTypeId)).rejects.toThrow(AccessDeniedAdminOnlyException);
    });

    it('hides lead events from the guest feed for members', async () => {
      await prisma.event.update({ where: { eventId: leadEventId }, data: { status: Event_Status.SCHEDULED } });
      const { instances } = await CalendarService.getGuestEventFeed(member, organization, 'past');
      expect(instances.map((instance) => instance.eventId)).not.toContain(leadEventId);
    });

    it('only lets leadership see review bookings', async () => {
      await expect(CalendarService.getReviewBookingEvents(member, organization)).rejects.toThrow(AccessDeniedException);
      await expect(CalendarService.getReviewBookingEvents(leadership, organization)).resolves.toBeDefined();
    });

    it('only lets leadership and above be invited to lead events', async () => {
      await expect(createEventOfType(adminUser, leadType.eventTypeId, [member.userId])).rejects.toThrow(
        new HttpException(400, `Only leadership and above can be invited to lead calendar events: Dick Grayson`)
      );
      await expect(createEventOfType(adminUser, leadType.eventTypeId, [leadership.userId])).resolves.toBeTruthy();
    });

    it('hides lead events from the upcoming events of a member who ends up on one', async () => {
      // e.g. through a team or an invite from before the calendar became a lead calendar
      await prisma.event.update({
        where: { eventId: leadEventId },
        data: { optionalMembers: { connect: { userId: member.userId } } }
      });
      const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await prisma.schedule_Slot.updateMany({
        where: { eventId: leadEventId },
        data: { startTime: start, endTime: new Date(start.getTime() + 60 * 60 * 1000) }
      });
      const endPeriod = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);

      const memberUpcoming = await CalendarService.getMyUpcomingEvents(member, organization, endPeriod, true);
      expect(memberUpcoming.map((event) => event.eventId)).not.toContain(leadEventId);
      const adminUpcoming = await CalendarService.getMyUpcomingEvents(adminUser, organization, endPeriod, true);
      expect(adminUpcoming.map((event) => event.eventId)).toContain(leadEventId);
    });

    it('rejects attendance on lead calendar event types', async () => {
      const [leadCalendarId] = leadType.calendarIds;
      await expect(
        CalendarService.createEventType(
          adminUser,
          'Lead Attendance',
          [leadCalendarId],
          organization,
          true,
          true,
          true, // teams
          false,
          true,
          false,
          false,
          false,
          false,
          false,
          false,
          true,
          false,
          false,
          false,
          true // takeAttendance
        )
      ).rejects.toThrow(new HttpException(400, 'Event types on a lead calendar cannot take attendance'));
    });

    it('rejects turning a calendar with attendance event types into a lead calendar', async () => {
      await prisma.event_Type.update({ where: { eventTypeId: eventType.eventTypeId }, data: { takeAttendance: true } });
      await expect(
        CalendarService.editCalendar(
          adminUser,
          calendar.calendarId,
          calendar.name,
          'desc',
          '#000000',
          false,
          true,
          organization
        )
      ).rejects.toThrow(new HttpException(400, 'Event types on a lead calendar cannot take attendance'));
    });

    it('shows a member the lead event they need to approve, redacted', async () => {
      // the member's booking comes first, so the admin's later lead event at the same place needs the member's approval
      await prisma.event.update({ where: { eventId: leadEventId }, data: { dateDeleted: new Date() } });
      const openType = await createType('Open Meeting', [calendar.calendarId]);
      await createEventOfType(member, openType.eventTypeId);
      const { eventId: pendingLeadEventId } = await createEventOfType(adminUser, leadType.eventTypeId);

      const conflicts = await CalendarService.getMyConflicts(member, organization);
      const review = conflicts.find((conflict) => conflict.isCurrentUserApprover);
      expect(review?.event.eventId).toBe(pendingLeadEventId);
      expect(review?.event.title).toBe('Leadership Event');
      expect(review?.event.description).toBeUndefined();
    });

    it('redacts a conflicting lead event for a member', async () => {
      const openType = await createType('Open Meeting', [calendar.calendarId]);
      await createEventOfType(member, openType.eventTypeId);

      const conflicts = await CalendarService.getMyConflicts(member, organization);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].conflictingEvent.eventId).toBe(leadEventId);
      expect(conflicts[0].conflictingEvent.title).toBe('Leadership Event');
      expect(conflicts[0].conflictingEvent.description).toBeUndefined();
    });
  });
});
