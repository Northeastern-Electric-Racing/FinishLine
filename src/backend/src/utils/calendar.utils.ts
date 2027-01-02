import { Prisma, Event_Type, Organization } from '@prisma/client';
import {
  User,
  ScheduleSlotCreateArgs,
  EventDocumentCreateArgs,
  Document,
  ConflictStatus,
  BaseEvent,
  isAdmin,
  isHead,
  isLeadership,
  notGuest,
  Role
} from 'shared';
import {
  AccessDeniedAdminOnlyException,
  AccessDeniedException,
  AccessDeniedGuestException,
  DeletedException,
  HttpException,
  InvalidEventTypeConfigurationException,
  InvalidOrganizationException,
  NotFoundException
} from './errors.utils.js';
import prisma, { PrismaTransactionClient } from '../prisma/prisma.js';
import { getBaseEventQueryArgs } from '../prisma-query-args/event.query-args.js';
import { baseEventTransformer } from '../transformers/calendar.transformer.js';
import { getDevNotificationChannelId, isSlackChannelMember } from './slack.utils.js';
import { getBotChannels } from '../integrations/slack.js';
import { getUserSlackId, userHasPermission } from './users.utils.js';

/**
 * A schedule slot that overlaps [start, end]. Each slot is checked on its own, so a recurring event whose first slot is
 * before the range still matches through its later slots
 */
export const scheduleSlotOverlapWhere = (start?: Date, end?: Date): Prisma.Schedule_SlotWhereInput => ({
  ...(start && { endTime: { gte: start } }),
  ...(end && { startTime: { lte: end } })
});

export function buildScheduledTimesOverlap(start?: Date, end?: Date): Prisma.Schedule_SlotListRelationFilter | undefined {
  if (!start && !end) return undefined;
  return { some: scheduleSlotOverlapWhere(start, end) };
}

/**
 * Events the user is on: a required or optional member, the creator, or, with includeTeamEvents, on (as a member, lead,
 * or head) one of the event's teams, a team of the event's team type, or a team of a project one of its work packages is in
 */
export const eventsUserIsOnWhere = (userId: string, includeTeamEvents = true): Prisma.EventWhereInput => {
  const userOnTeam: Prisma.TeamWhereInput = {
    OR: [{ members: { some: { userId } } }, { leads: { some: { userId } } }, { headId: userId }]
  };
  return {
    OR: [
      { requiredMembers: { some: { userId } } },
      { optionalMembers: { some: { userId } } },
      { userCreatedId: userId },
      ...(includeTeamEvents
        ? [
            { teams: { some: userOnTeam } },
            { teamType: { teams: { some: userOnTeam } } },
            { workPackages: { some: { project: { teams: { some: userOnTeam } } } } }
          ]
        : [])
    ]
  };
};

/**
 * Throws unless the event exists, isn't deleted, and belongs to the organization
 */
export function assertEventInOrganization<T extends { dateDeleted: Date | null; eventType: { organizationId: string } }>(
  event: T | null,
  eventId: string,
  organization: Organization
): asserts event is T {
  if (!event) throw new NotFoundException('Event', eventId);
  if (event.dateDeleted) throw new DeletedException('Event', eventId);
  if (event.eventType.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Event');
}

/**
 * Event types on a lead calendar. Their events are only visible to leadership and above, and only admins and above can
 * create or edit them. A type counts while it is linked to any lead calendar, deleted or not, so hiding fails closed.
 */
const onLeadCalendarWhere: Prisma.Event_TypeWhereInput = { calendars: { some: { isLeadCalendar: true } } };

/**
 * Whether the viewer can see events on lead calendars
 *
 * @param viewer the user reading the events, or null for public pages (bay dashboard TV) that have no user
 * @param organizationId the organization the events are in
 */
export const canSeeLeadCalendars = async (viewer: Pick<User, 'userId'> | null, organizationId: string): Promise<boolean> =>
  viewer !== null && (await userHasPermission(viewer.userId, organizationId, isLeadership));

/**
 * The event type filter every event and event type read goes through: the organization's event types, minus those on a
 * lead calendar when the viewer can't see them. Use it as the `eventType` of an event where, or as an event type where.
 *
 * @param viewer the user reading the events, or null for public pages that have no user (always hides lead events)
 * @param organizationId the organization the events are in
 */
export const visibleEventTypeWhere = async (
  viewer: Pick<User, 'userId'> | null,
  organizationId: string
): Promise<Prisma.Event_TypeWhereInput> => ({
  organizationId,
  ...(!(await canSeeLeadCalendars(viewer, organizationId)) && { NOT: onLeadCalendarWhere })
});

/**
 * Whether an event type is on a lead calendar
 *
 * @param eventType an event type with its calendars' isLeadCalendar selected
 */
export const isOnLeadCalendar = (eventType: { calendars: { isLeadCalendar: boolean }[] }): boolean =>
  eventType.calendars.some((calendar) => calendar.isLeadCalendar);

/**
 * Throws unless the viewer can see events of this event type. Thrown as not found so a non-lead can't tell a lead
 * event exists.
 *
 * @param eventType the event's type with its calendars' isLeadCalendar selected
 * @param viewer the user reading the event
 * @param eventId the event id, for the error
 * @param organizationId the organization the event is in
 */
export const assertCanSeeEventType = async (
  eventType: { calendars: { isLeadCalendar: boolean }[] },
  viewer: User,
  eventId: string,
  organizationId: string
): Promise<void> => {
  if (isOnLeadCalendar(eventType) && !(await canSeeLeadCalendars(viewer, organizationId))) {
    throw new NotFoundException('Event', eventId);
  }
};

/**
 * Throws unless the user can create or edit events of this event type: admins for types on a lead calendar, heads for
 * head-only types, and any non-guest otherwise.
 *
 * @param eventType the event type with its calendars' isLeadCalendar selected
 * @param user the user creating or editing the event
 * @param organizationId the organization the event type is in
 * @param action what the user is doing, for the error message
 */
export const assertCanCreateEventsOfType = async (
  eventType: Pick<Event_Type, 'onlyHeadsOrAboveForEventCreation'> & { calendars: { isLeadCalendar: boolean }[] },
  user: User,
  organizationId: string,
  action: string
): Promise<void> => {
  if (isOnLeadCalendar(eventType)) {
    if (!(await userHasPermission(user.userId, organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException(`${action} under a lead calendar event type`);
    }
  } else if (eventType.onlyHeadsOrAboveForEventCreation) {
    if (!(await userHasPermission(user.userId, organizationId, isHead))) {
      throw new AccessDeniedException(`Only admins and heads can ${action} under this event type`);
    }
  } else if (!(await userHasPermission(user.userId, organizationId, notGuest))) {
    throw new AccessDeniedGuestException(action);
  }
};

/**
 * Throws unless every invited user is leadership or above, since only they can see lead calendar events. Call it with
 * the required and optional members of an event whose type is on a lead calendar.
 *
 * @param userIds the invited users
 * @param organizationId the organization the event is in
 */
export const assertLeadEventInvitees = async (userIds: string[], organizationId: string): Promise<void> => {
  if (userIds.length === 0) return;
  const users = await prisma.user.findMany({
    where: { userId: { in: userIds } },
    select: { firstName: true, lastName: true, roles: { where: { organizationId }, select: { roleType: true } } }
  });
  const belowLeadership = users.filter((user) => !isLeadership(user.roles[0]?.roleType as Role | undefined));
  if (belowLeadership.length > 0) {
    const names = belowLeadership.map((user) => `${user.firstName} ${user.lastName}`).join(', ');
    throw new HttpException(400, `Only leadership and above can be invited to lead calendar events: ${names}`);
  }
};

/**
 * Throws if an event type that takes attendance would be on a lead calendar. Attendance is posted in the event's team
 * channels, which reach members below leadership.
 *
 * @param takeAttendance whether the event type takes attendance
 * @param calendars the calendars the event type will be on
 */
export const assertNoAttendanceOnLeadCalendar = (
  takeAttendance: boolean,
  calendars: { isLeadCalendar: boolean }[]
): void => {
  if (takeAttendance && calendars.some((calendar) => calendar.isLeadCalendar)) {
    throw new HttpException(400, 'Event types on a lead calendar cannot take attendance');
  }
};

/**
 * Throws if the organization already has a lead calendar other than this one, since only one is allowed at a time.
 * Rejects instead of unflagging the old one, which would quietly show its events to members below leadership.
 * Locks per organization so two concurrent requests can't both pass the check.
 *
 * @param tx the transaction the calendar is created or edited in
 * @param organizationId the organization the calendar is in
 * @param calendarId the calendar being edited, left out when creating one
 */
export const assertNoOtherLeadCalendar = async (
  tx: PrismaTransactionClient,
  organizationId: string,
  calendarId?: string
): Promise<void> => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-calendar:${organizationId}`}))`;

  const existing = await tx.calendar.findFirst({
    where: { organizationId, isLeadCalendar: true, dateDeleted: null, ...(calendarId && { NOT: { calendarId } }) },
    select: { name: true }
  });
  if (existing) {
    throw new HttpException(409, `Only one lead calendar is allowed, and ${existing.name} already is one`);
  }
};

/**
 * Hides the details of an event the viewer can't see but still needs to know about, such as a lead event their booking
 * conflicts with. The times, location, and creator stay so they know when, where, and who to ask.
 */
export const redactEventDetails = (event: BaseEvent): BaseEvent => ({
  ...event,
  title: 'Leadership Event',
  zoomLink: undefined,
  description: undefined,
  questionDocumentLink: undefined,
  notificationChannelIds: [],
  teamType: undefined
});

export const isUserOnEvent = async (userId: string, eventId: string): Promise<boolean> => {
  const count = await prisma.event.count({ where: { eventId, ...eventsUserIsOnWhere(userId) } });
  return count > 0;
};

/**
 * Validates that an event's data matches its event type configuration.
 * Throws an exception if required fields are missing or if fields are provided that the event type doesn't allow.
 *
 * @param eventType The event type to validate against
 * @param eventData The event data to validate
 * @throws InvalidEventTypeConfigurationException if validation fails
 */
export function validateEventTypeConfiguration(
  eventType: Event_Type,
  eventData: {
    requiredMemberIds: string[];
    optionalMemberIds: string[];
    teamIds: string[];
    shopIds: string[];
    machineryIds: string[];
    workPackageIds: string[];
    documents: EventDocumentCreateArgs[];
    scheduleSlots: ScheduleSlotCreateArgs[];
    initialDateScheduled?: Date;
    teamTypeId?: string;
    location?: string;
    zoomLink?: string;
    questionDocumentLink?: string;
    description?: string;
  }
): void {
  const requiresLocationOrZoom = eventType.location || eventType.zoomLink;

  const missingBoth = !eventData.location && !eventData.zoomLink;

  // Check required fields
  if (requiresLocationOrZoom && missingBoth) {
    throw new InvalidEventTypeConfigurationException('a location or zoom link');
  }

  // For requiresConfirmation events, the event must have an initialDateScheduled
  if (eventType.requiresConfirmation && !eventData.initialDateScheduled) {
    throw new InvalidEventTypeConfigurationException('an initial date scheduled');
  }

  // For non-requiresConfirmation events, there must be at least one schedule slot
  if (!eventType.requiresConfirmation && eventData.scheduleSlots.length === 0) {
    throw new InvalidEventTypeConfigurationException('at least one schedule slot');
  }

  // Check disallowed fields (inverse validation)
  if (!eventType.requiredMembers && eventData.requiredMemberIds.length > 0) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow required members');
  }
  if (!eventType.optionalMembers && eventData.optionalMemberIds.length > 0) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow optional members');
  }
  if (!eventType.location && eventData.location) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow a location');
  }
  if (!eventType.zoomLink && eventData.zoomLink) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow a zoom link');
  }
  if (!eventType.shop && eventData.shopIds.length > 0) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow shops');
  }
  if (!eventType.machinery && eventData.machineryIds.length > 0) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow machinery');
  }
  if (!eventType.workPackage && eventData.workPackageIds.length > 0) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow work packages');
  }
  if (!eventType.questionDocument && eventData.questionDocumentLink) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow a question document');
  }
  if (!eventType.documents && eventData.documents.length > 0) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow documents');
  }
  if (!eventType.description && eventData.description) {
    throw new InvalidEventTypeConfigurationException('Event type does not allow a description');
  }
}

/**
 * Checks if there are any scheduling conflicts with existing events.
 * A conflict occurs when events overlap in both time and location.
 *
 * @param scheduleSlots The schedule slots to check (individual occurrences with full datetimes)
 * @param location The location to check
 * @param organization The organization
 * @param eventId The event ID to exclude from conflict check (for edits)
 * @returns An object with hasConflict boolean and the conflicting event (if any). conflictingEventOnLeadCalendar says
 * whether that event is on a lead calendar, so callers showing it to a non-lead can redact it (see redactEventDetails)
 */
export async function checkEventConflicts(
  scheduleSlots: ScheduleSlotCreateArgs[],
  organization: Organization,
  location?: string,
  eventId?: string
): Promise<{
  hasConflict: boolean;
  conflictingEvent?: BaseEvent;
  conflictingEventOnLeadCalendar?: boolean;
  overlapStart?: Date;
}> {
  // No conflict if there's no location
  if (!location) {
    return { hasConflict: false };
  }

  // No conflict if there are no schedule slots
  if (scheduleSlots.length === 0) {
    return { hasConflict: false };
  }

  // To limit speed issues, find min start and max end across time slots being checked, and limit potential conflicts to that range
  let minStart: Date | null = null;
  let maxEnd: Date | null = null;

  for (const slot of scheduleSlots) {
    if (slot.startTime) {
      if (!minStart || slot.startTime < minStart) {
        minStart = slot.startTime;
      }
    }
    if (slot.endTime) {
      if (!maxEnd || slot.endTime > maxEnd) {
        maxEnd = slot.endTime;
      }
    }
  }

  // Find all events in the same organization with the same location
  const potentialConflicts = await prisma.event.findMany({
    where: {
      eventId: eventId ? { not: eventId } : undefined,
      location,
      dateDeleted: null,
      approved: { in: [ConflictStatus.APPROVED, ConflictStatus.NO_CONFLICT] },
      eventType: {
        organizationId: organization.organizationId
      },
      scheduledTimes: buildScheduledTimesOverlap(minStart ?? undefined, maxEnd ?? undefined)
    },
    select: {
      ...getBaseEventQueryArgs().select,
      eventType: { select: { calendars: { select: { isLeadCalendar: true } } } }
    }
  });

  // Check each new schedule slot against existing event slots
  for (const newSlot of scheduleSlots) {
    for (const event of potentialConflicts) {
      for (const existingSlot of event.scheduledTimes) {
        if (!existingSlot.startTime || !existingSlot.endTime) continue;

        // Check if events overlap
        // If both are all-day events on the same day, they conflict
        if (newSlot.allDay && existingSlot.allDay) {
          const newDate = new Date(newSlot.startTime);
          const existingDate = new Date(existingSlot.startTime);

          // Normalize to compare dates only
          newDate.setHours(0, 0, 0, 0);
          existingDate.setHours(0, 0, 0, 0);

          if (newDate.getTime() === existingDate.getTime()) {
            return {
              hasConflict: true,
              conflictingEvent: baseEventTransformer(event),
              conflictingEventOnLeadCalendar: isOnLeadCalendar(event.eventType),
              overlapStart: existingSlot.startTime
            };
          }
        }
        // If one is all-day, check if the all-day event's date overlaps with the timed event
        else if (newSlot.allDay || existingSlot.allDay) {
          const allDaySlot = newSlot.allDay ? newSlot : existingSlot;
          const timedSlot = newSlot.allDay ? existingSlot : newSlot;

          const allDayDate = new Date(allDaySlot.startTime!);
          allDayDate.setHours(0, 0, 0, 0);

          const timedStart = new Date(timedSlot.startTime!);
          const timedDate = new Date(timedStart);
          timedDate.setHours(0, 0, 0, 0);

          if (allDayDate.getTime() === timedDate.getTime()) {
            return {
              hasConflict: true,
              conflictingEvent: baseEventTransformer(event),
              conflictingEventOnLeadCalendar: isOnLeadCalendar(event.eventType),
              overlapStart: existingSlot.startTime
            };
          }
        }
        // Both have specific times - check for time overlap
        else {
          const newStart = new Date(newSlot.startTime).getTime();
          const newEnd = new Date(newSlot.endTime).getTime();
          const existingStart = new Date(existingSlot.startTime).getTime();
          const existingEnd = new Date(existingSlot.endTime).getTime();

          const timeOverlap = newStart < existingEnd && newEnd > existingStart;

          if (timeOverlap) {
            return {
              hasConflict: true,
              conflictingEvent: baseEventTransformer(event),
              conflictingEventOnLeadCalendar: isOnLeadCalendar(event.eventType),
              overlapStart: existingSlot.startTime
            };
          }
        }
      }
    }
  }

  return { hasConflict: false };
}

/**
 * This function removes any deleted documents and adds any new documents
 * @param documents the new list of documents to compare against the old ones
 * @param currentDocuments the current list of documents on the event that's being edited
 */
export const removeDeletedEventDocuments = async (
  newDocuments: EventDocumentCreateArgs[],
  currentDocuments: Document[],
  submitter: User
) => {
  if (currentDocuments.length === 0) return;
  const deletedDocuments = currentDocuments.filter(
    (currentDocument) => !newDocuments.find((document) => document.googleFileId === currentDocument.googleFileId)
  );

  //mark any deleted documents as deleted in the database
  await prisma.document.updateMany({
    where: { documentId: { in: deletedDocuments.map((document) => document.documentId) } },
    data: {
      dateDeleted: new Date(),
      deletedByUserId: submitter.userId
    }
  });
};

/**
 * Finds all schedule slots that have the same time-of-day pattern as the original slot.
 * This is used for "edit all in series" functionality where we want to update all slots
 * that were created with the same recurring time pattern.
 *
 * @param allSlots All schedule slots for an event
 * @param originalSlotId The ID of the slot being edited
 * @returns Array of schedule slots that match the original slot's time-of-day pattern
 */
export const findMatchingTimeOfDaySlots = <T extends { scheduleSlotId: string; startTime: Date; endTime: Date }>(
  allSlots: T[],
  originalSlotId: string
): T[] => {
  const originalSlot = allSlots.find((s) => s.scheduleSlotId === originalSlotId);

  if (!originalSlot || !originalSlot.startTime || !originalSlot.endTime) {
    // If we can't find the original slot or it has no times, return just that slot
    const slot = allSlots.find((s) => s.scheduleSlotId === originalSlotId);
    return slot ? [slot] : [];
  }

  const originalStartHour = originalSlot.startTime.getHours();
  const originalStartMinute = originalSlot.startTime.getMinutes();
  const originalEndHour = originalSlot.endTime.getHours();
  const originalEndMinute = originalSlot.endTime.getMinutes();

  // Find all slots that have the same time-of-day
  return allSlots.filter((slot) => {
    if (!slot.startTime || !slot.endTime) return false;
    return (
      slot.startTime.getHours() === originalStartHour &&
      slot.startTime.getMinutes() === originalStartMinute &&
      slot.endTime.getHours() === originalEndHour &&
      slot.endTime.getMinutes() === originalEndMinute
    );
  });
};

/**
 * Ensures the given notification channel ids are channels the Slack bot can currently see and
 * that the given user is a member of every one of them, public or private. Both are resolved
 * live from Slack, so a channel the bot has since left or that no longer exists is rejected.
 * @param submitter The user selecting the notification channels
 * @param notificationChannelIds The notification channel ids to validate
 * @throws NotFoundException if a channel id isn't currently visible to the Slack bot
 * @throws AccessDeniedException if the user isn't a member of one of the selected channels
 */
export const validateNotificationChannelIds = async (submitter: User, notificationChannelIds: string[]) => {
  const devChannelId = getDevNotificationChannelId();
  const channelIdsToCheck = notificationChannelIds.filter((id) => id !== devChannelId);
  if (channelIdsToCheck.length === 0) return;

  const botChannels = await getBotChannels();
  const botChannelIds = new Set(botChannels.map((channel) => channel.id));
  const missingIds = channelIdsToCheck.filter((id) => !botChannelIds.has(id));
  if (missingIds.length > 0) {
    throw new NotFoundException('Notification Channel', missingIds.join(', '));
  }

  const submitterSlackId = await getUserSlackId(submitter.userId);
  const accessResults = await Promise.all(
    channelIdsToCheck.map((channelId) => isSlackChannelMember(submitterSlackId, channelId))
  );

  if (accessResults.some((hasAccess) => !hasAccess)) {
    throw new AccessDeniedException('You are not a member of one or more of the selected notification channels');
  }
};
