import { Faker } from '@faker-js/faker';
import { Conflict_Status, Event_Status, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import { arrayOrNull } from '../utils/arrays.js';
import { addDaysToDate } from 'shared';
import { DAY_MS, MINUTE_MS } from '../../utils/time.utils.js';
import { seedConfig } from '../seed-config.js';

type ConflictResult = {
  approved: Conflict_Status;
  approvalRequiredFromUserId: string | undefined;
};

const EVENT_TITLE_PREFIXES = [
  'Design Review -',
  'Design Review -',
  'Design Review -',
  'Design Review -',
  'Weekly Meeting -',
  'Team Meeting -',
  'Knowledge Transfer -',
  'Office Hours -',
  'Bay Time -',
  'Planning Meeting -'
];

export const EVENT_LOCATIONS = [
  'The Bay',
  'Richards 054',
  'Richards 300',
  'Hastings 211',
  'Egan 206',
  'Curry 435',
  'Snell 031',
  'Robinson 107',
  'Zoom',
  'Bay/Zoom',
  null,
  null,
  null
];

export const EVENT_DESCRIPTIONS = [
  'Weekly team meeting to go over project updates.',
  'Design review for current project phase.',
  'Office hours for team members to ask questions.',
  'Knowledge transfer session for new members.',
  'Bay time for hands-on work.',
  'Planning session for upcoming milestones.'
];

export const EVENTS_PER_PROJECT = 3;
export const DOCUMENT_PROBABILITY = 0.6;
export const MEETING_ATTENDANCE_PROBABILITY = 0.4;
const EVENT_DATE_BUFFER_DAYS = 7;
export const DAYS_AFTER_NO_EVENT = 20;
const CONFIRMED_WINDOW = 14;

export const generateEventCount = (faker: Faker): number => faker.number.int({ min: 1, max: EVENTS_PER_PROJECT });

export const generateEventWorkPackageLinkCount = (faker: Faker): number =>
  faker.helpers.weightedArrayElement(seedConfig.event.workPackageLinkWeights);

export const generateScheduleSlotCount = (faker: Faker, title: string): number => {
  const isRecurring =
    title.includes('Weekly') || title.includes('Meeting') || title.includes('Office Hours') || title.includes('Bay Time');

  if (isRecurring) {
    return faker.number.int({ min: 4, max: 12 });
  }

  return faker.number.int({ min: 1, max: 2 });
};

export const generateInitialDateOffset = (faker: Faker, availableDays: number, isCurrentYear: boolean): number => {
  if (isCurrentYear) {
    return faker.number.int({ min: 0, max: Math.min(DAYS_AFTER_NO_EVENT, availableDays) });
  }
  return faker.number.int({ min: 0, max: Math.max(0, availableDays) });
};

export const shouldCreateDocument = (faker: Faker): boolean => faker.datatype.boolean({ probability: DOCUMENT_PROBABILITY });

export const shouldCreateMeetingAttendance = (faker: Faker): boolean =>
  faker.datatype.boolean({ probability: MEETING_ATTENDANCE_PROBABILITY });

// Picks between 40% and 100% of the team's roster to attend, always at least one person.
export const generateRosterAttendeeCount = (faker: Faker, rosterSize: number): number =>
  Math.max(1, Math.round(rosterSize * faker.number.float({ min: 0.4, max: 1 })));

export const generateNewMemberSignUps = (faker: Faker): number => faker.number.int({ min: 5, max: 80 });

export const NEW_MEMBER_EVENT_TYPE_NAME = 'New Member Event';
export const NEW_MEMBER_EVENT_TITLES = ['Club Fair', 'Member Mixer', 'Info Session', 'Open House', 'Shop Tour'];
export const NEW_MEMBER_TERMS_SEEDED = 6;

/**
 * Plans the date of one new member event inside a recruitment term. Fall events land in
 * September/October and spring events in January/February, matching when sign-ups happen.
 */
export const generateNewMemberEventDate = (faker: Faker, year: number, isFall: boolean): Date =>
  new Date(
    year,
    isFall ? faker.number.int({ min: 8, max: 9 }) : faker.number.int({ min: 0, max: 1 }),
    faker.number.int({ min: 1, max: 28 })
  );

export const generateLocation = (faker: Faker): string | null => arrayOrNull(faker, EVENT_LOCATIONS, 0.5);

export const generateEventDescription = (faker: Faker): string | null => arrayOrNull(faker, EVENT_DESCRIPTIONS, 0.5);

export const generateZoomLink = (faker: Faker): string | null => {
  if (!faker.datatype.boolean({ probability: 0.5 })) return null;
  return `https://northeastern.zoom.us/j/${faker.string.numeric(11)}`;
};

export const generateQuestionDocumentLink = (faker: Faker): string | null => {
  if (!faker.datatype.boolean({ probability: 0.6 })) return null;
  return `https://docs.google.com/document/d/${faker.string.alphanumeric(44)}/edit`;
};

export const generateEventTitle = (faker: Faker, projectName: string): string => {
  const prefix = faker.helpers.arrayElement(EVENT_TITLE_PREFIXES);
  return `${prefix} ${projectName}`;
};

export const generateEventDateCreated = (faker: Faker, initialDateScheduled: Date): Date =>
  addDaysToDate(initialDateScheduled, -faker.number.int({ min: 1, max: 14 }));

export const generateEventStatus = (
  faker: Faker,
  requiresConfirmation: boolean,
  initialDateScheduled: Date,
  now: Date
): Event_Status => {
  const daysUntilDue = Math.floor((initialDateScheduled.getTime() - now.getTime()) / DAY_MS);

  if (requiresConfirmation && daysUntilDue > 0) return Event_Status.UNCONFIRMED;

  // Confirmed status only gets a change in a window of time since they are very rare and not common amongst an aggegate dataset
  if (requiresConfirmation && daysUntilDue > 0 && daysUntilDue < CONFIRMED_WINDOW) {
    return faker.helpers.weightedArrayElement([
      { weight: 70, value: Event_Status.UNCONFIRMED },
      { weight: 20, value: Event_Status.SCHEDULED },
      { weight: 10, value: Event_Status.CONFIRMED }
    ]);
  }

  if (daysUntilDue < -EVENT_DATE_BUFFER_DAYS) {
    return faker.helpers.weightedArrayElement([
      { weight: 50, value: Event_Status.DONE },
      { weight: 50, value: Event_Status.SCHEDULED }
    ]);
  }

  if (daysUntilDue > 0) {
    return requiresConfirmation
      ? faker.helpers.weightedArrayElement([
          { weight: 60, value: Event_Status.UNCONFIRMED },
          { weight: 40, value: Event_Status.SCHEDULED }
        ])
      : faker.helpers.weightedArrayElement([
          { weight: 60, value: Event_Status.SCHEDULED },
          { weight: 40, value: Event_Status.UNCONFIRMED }
        ]);
  }

  return faker.helpers.weightedArrayElement([
    { weight: 50, value: Event_Status.SCHEDULED },
    { weight: 40, value: Event_Status.UNCONFIRMED },
    { weight: 10, value: Event_Status.DONE }
  ]);
};

export const generateConflictStatus = (faker: Faker, creators: { userId: string }[]): ConflictResult => {
  const approved = faker.helpers.weightedArrayElement([
    { weight: 85, value: Conflict_Status.NO_CONFLICT },
    { weight: 10, value: Conflict_Status.PENDING },
    { weight: 5, value: Conflict_Status.APPROVED }
  ]);

  if (approved === Conflict_Status.NO_CONFLICT) {
    return { approved, approvalRequiredFromUserId: undefined };
  }

  return {
    approved,
    approvalRequiredFromUserId: faker.helpers.arrayElement(creators).userId
  };
};

export const generateScheduleSlotTimes = (faker: Faker, baseDate: Date): { startTime: Date; endTime: Date } => {
  const startTime = new Date(baseDate);
  startTime.setHours(faker.number.int({ min: 9, max: 20 }), faker.helpers.arrayElement([0, 30]), 0, 0);

  const durationHours = faker.helpers.weightedArrayElement([
    { weight: 50, value: 1 },
    { weight: 30, value: 2 },
    { weight: 15, value: 1.5 },
    { weight: 5, value: 3 }
  ]);

  const endTime = new Date(startTime);
  endTime.setTime(endTime.getTime() + durationHours * 60 * 60 * 1000);

  return { startTime, endTime };
};

export const eventCreateInput = (
  eventType: {
    requiresConfirmation: boolean;
    location: boolean;
    zoomLink: boolean;
    questionDocument: boolean;
    description: boolean;
    documents: boolean;
    requiredMembers: boolean;
    optionalMembers: boolean;
    workPackage: boolean;
  },
  title: string,
  userCreatedId: string,
  eventTypeId: string,
  status: Event_Status,
  approved: Conflict_Status,
  initialDateScheduled: Date,
  location: string | null,
  zoomLink: string | null,
  description: string | null,
  questionDocumentLink: string | null,
  requiredMemberIds: string[],
  optionalMemberIds: string[],
  confirmedMemberIds: string[],
  deniedMemberIds: string[],
  dateCreated: Date,
  approvalRequiredFromUserId?: string,
  workPackageIds: string[] = [],
  newMemberSignUps?: number
): Prisma.EventCreateInput => ({
  title,
  status,
  approved,
  initialDateScheduled,
  calendarEventIds: [],
  userCreated: { connect: { userId: userCreatedId } },
  eventType: { connect: { eventTypeId } },
  dateCreated,
  requiredMembers: {
    connect: [
      { userId: userCreatedId },
      ...requiredMemberIds.filter((id) => id !== userCreatedId).map((id) => ({ userId: id }))
    ]
  },
  ...(eventType.optionalMembers && optionalMemberIds.length > 0
    ? { optionalMembers: { connect: optionalMemberIds.map((userId) => ({ userId })) } }
    : {}),
  confirmedMembers: { connect: confirmedMemberIds.map((userId) => ({ userId })) },
  deniedMembers: { connect: deniedMemberIds.map((userId) => ({ userId })) },
  ...(newMemberSignUps !== undefined ? { newMemberSignUps } : {}),
  ...(eventType.location && location ? { location } : {}),
  ...(eventType.zoomLink && zoomLink ? { zoomLink } : {}),
  ...(eventType.description && description ? { description } : {}),
  ...(eventType.questionDocument && questionDocumentLink ? { questionDocumentLink } : {}),
  ...(approved !== Conflict_Status.NO_CONFLICT && approvalRequiredFromUserId
    ? { approvalRequiredBy: { connect: { userId: approvalRequiredFromUserId } } }
    : {}),
  // createEvent rejects work packages on an event type that doesn't allow them
  ...(eventType.workPackage && workPackageIds.length > 0
    ? { workPackages: { connect: workPackageIds.map((workPackageId) => ({ workPackageId })) } }
    : {})
});

export const scheduleSlotCreateInput = (
  eventId: string,
  startTime: Date,
  endTime: Date,
  allDay: boolean = false
): Prisma.Schedule_SlotCreateInput => ({
  startTime,
  endTime,
  allDay,
  event: { connect: { eventId } }
});

type CalendarEventConfig = {
  title: string;
  eventTypeName: string;
  location?: string;
  startDaysFromNow: number;
  startHour: number;
  endDaysFromNow: number;
  endHour: number;
  allDay: boolean;
};

// Add events from today to 5 days in the future, including all day event and multi day event.
// Useful for calendar widget visualizations
export const calendarEventConfigs: CalendarEventConfig[] = [
  {
    title: 'Docker Learning Session',
    eventTypeName: 'Educational',
    location: 'Richards 010',
    startDaysFromNow: 0,
    startHour: 2,
    endDaysFromNow: 0,
    endHour: 4,
    allDay: false
  },
  {
    title: 'General Engineering Meeting',
    eventTypeName: 'Manufacturing',
    location: 'Richards 050',
    startDaysFromNow: 0,
    startHour: 18,
    endDaysFromNow: 0,
    endHour: 20,
    allDay: false
  },
  {
    title: 'Bay Cleanup',
    eventTypeName: 'Manufacturing',
    startDaysFromNow: 1,
    startHour: 0,
    endDaysFromNow: 2,
    endHour: 0,
    allDay: true
  },
  {
    title: 'Design Freeze Deadline',
    eventTypeName: 'Deadline/Heads Up',
    startDaysFromNow: 1,
    startHour: 17,
    endDaysFromNow: 1,
    endHour: 18,
    allDay: false
  },
  {
    title: 'Bay Time',
    eventTypeName: 'Misc. Event (Standard)',
    startDaysFromNow: 0,
    startHour: 0,
    endDaysFromNow: 3,
    endHour: 0,
    allDay: true
  },
  {
    title: 'NER Social',
    eventTypeName: 'Misc. Event (Standard)',
    location: 'Curry Student Center',
    startDaysFromNow: 2,
    startHour: 18,
    endDaysFromNow: 2,
    endHour: 20,
    allDay: false
  },
  {
    title: 'Leads Sync',
    eventTypeName: 'Lead Meeting',
    location: 'Richards 050',
    startDaysFromNow: 1,
    startHour: 19,
    endDaysFromNow: 1,
    endHour: 20,
    allDay: false
  },
  {
    title: 'Admin Planning Meeting',
    eventTypeName: 'Admin Meeting',
    location: 'Curry Student Center',
    startDaysFromNow: 3,
    startHour: 16,
    endDaysFromNow: 3,
    endHour: 17,
    allDay: false
  },
  {
    title: 'FSAE Comp Prep Meeting',
    eventTypeName: 'FSAE',
    startDaysFromNow: 1,
    startHour: 10,
    endDaysFromNow: 1,
    endHour: 12,
    allDay: false
  }
];

export const calendarEventCreateInput = (
  userCreatedId: string,
  eventTypeId: string,
  config: CalendarEventConfig,
  now: Date
): Prisma.EventCreateInput => {
  const timeOnDay = (daysFromNow: number, hour: number) =>
    dayjs(now).startOf('day').add(daysFromNow, 'day').hour(hour).toDate();
  const startTime = timeOnDay(config.startDaysFromNow, config.startHour);
  const endTime = timeOnDay(config.endDaysFromNow, config.endHour);

  return {
    title: config.title,
    status: Event_Status.SCHEDULED,
    approved: Conflict_Status.NO_CONFLICT,
    location: config.location,
    initialDateScheduled: startTime,
    calendarEventIds: [],
    userCreated: { connect: { userId: userCreatedId } },
    eventType: { connect: { eventTypeId } },
    requiredMembers: { connect: [{ userId: userCreatedId }] },
    scheduledTimes: { create: { startTime, endTime, allDay: config.allDay } }
  };
};

export const documentCreateInput = (
  faker: Faker,
  eventId: string,
  createdByUserId: string,
  dateCreated: Date
): Prisma.DocumentCreateInput => ({
  googleFileId: `${faker.string.alphanumeric(33)}`,
  name: `document-${faker.string.uuid()}.pdf`,
  dateCreated,
  createdBy: { connect: { userId: createdByUserId } },
  documentEvent: { connect: { eventId } }
});

export const meetingAttendanceCreateInput = (
  faker: Faker,
  organizationId: string,
  teamId: string,
  userCreatedId: string,
  attendeeIds: string[],
  initialDateScheduled: Date
): Prisma.Meeting_AttendanceCreateInput => {
  const openedAt = initialDateScheduled;
  const closedAt = new Date(openedAt);
  closedAt.setTime(openedAt.getTime() + faker.number.int({ min: 60, max: 120 }) * MINUTE_MS);

  return {
    slackChannelId: `C${faker.string.alphanumeric(10).toUpperCase()}`,
    slackMessageTimestamp: `${Math.floor(openedAt.getTime() / 1000)}.${faker.string.numeric(6)}`,
    openedAt,
    closedAt,
    organization: { connect: { organizationId } },
    team: { connect: { teamId } },
    userCreated: { connect: { userId: userCreatedId } },
    attendees: { connect: attendeeIds.map((userId) => ({ userId })) }
  };
};
