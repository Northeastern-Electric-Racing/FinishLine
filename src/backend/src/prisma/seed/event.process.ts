import { SeedProcess } from '../processes/seed-process.js';
import { OrganizationOutput, OrganizationProcess } from './organization.process.js';
import { UsersOutput, UsersProcess } from './user.process.js';
import { ConfigDataOutput, ConfigDataProcess } from './config-data.process.js';
import { TeamOutput, TeamProcess } from './team.process.js';
import { TeamJoinRequestProcess } from './team-join-request.process.js';
import { ProjectOutput, ProjectProcess } from './project.process.js';
import { WorkPackageOutput, WorkPackageProcess } from './work-package.process.js';
import { CarOutput, WorkPackageContext } from '../context.js';
import { CarProcess } from './car.process.js';
import {
  calendarEventConfigs,
  calendarEventCreateInput,
  DAYS_AFTER_NO_EVENT,
  documentCreateInput,
  eventCreateInput,
  generateConflictStatus,
  generateEventCount,
  generateEventDateCreated,
  generateEventDescription,
  generateEventStatus,
  generateEventTitle,
  generateEventWorkPackageLinkCount,
  generateInitialDateOffset,
  generateLocation,
  generateQuestionDocumentLink,
  generateRosterAttendeeCount,
  generateScheduleSlotCount,
  generateScheduleSlotTimes,
  generateZoomLink,
  meetingAttendanceCreateInput,
  scheduleSlotCreateInput,
  shouldCreateDocument,
  shouldCreateMeetingAttendance
} from '../factories/event.factory.js';
import { leadEventTypeNames } from '../factories/config-data.factory.js';
import { addDaysToDate } from 'shared';
import { clampDate, daysBetween } from '../dates.js';
import { Event_Status } from '@prisma/client';
import { DAY_MS } from '../../utils/time.utils.js';

type EventType = ConfigDataOutput['eventTypes'][number];

type EventInput = OrganizationOutput &
  UsersOutput &
  ConfigDataOutput &
  TeamOutput &
  CarOutput &
  ProjectOutput &
  WorkPackageOutput;

export class EventProcess extends SeedProcess<EventInput, Record<string, never>> {
  dependencies() {
    return [
      OrganizationProcess,
      UsersProcess,
      ConfigDataProcess,
      TeamProcess,
      // Ensures guest -> member promotions from approved join requests have landed before this
      // process picks event attendees from the `members` pool.
      TeamJoinRequestProcess,
      CarProcess,
      ProjectProcess,
      WorkPackageProcess
    ];
  }

  async run({
    organization,
    projects,
    leadership,
    heads,
    admins,
    appAdmins,
    members,
    teams,
    eventTypes,
    workPackagesByProjectId
  }: EventInput): Promise<Record<string, never>> {
    const { organizationId } = organization;
    const creators = [...leadership, ...heads, ...admins, ...appAdmins];
    const allUsers = [...members, ...leadership, ...heads, ...admins, ...appAdmins];
    const headsOrAbove = [...heads, ...admins, ...appAdmins];
    const adminsOrAbove = [...admins, ...appAdmins];

    // createEvent only lets admins create events under admin-only types, and heads under head-only types
    const creatorsFor = (eventType: EventType) =>
      eventType.onlyAdminsOrAboveForEventCreation
        ? adminsOrAbove
        : eventType.onlyHeadsOrAboveForEventCreation
          ? headsOrAbove
          : creators;
    // lead calendar events are hidden from users below leadership, so only invite leadership and above
    const attendeesFor = (eventType: EventType) => (leadEventTypeNames.has(eventType.name) ? creators : allUsers);

    // Preload each team's roster (members + leads + head) once so meeting-attendance seeding can
    // draw attendees from the real roster without an extra query per meeting.
    const teamRosters = await this.prisma.team.findMany({
      where: { teamId: { in: teams.map((team) => team.teamId) } },
      select: { teamId: true, headId: true, members: { select: { userId: true } }, leads: { select: { userId: true } } }
    });
    const rosterIdsByTeamId = new Map<string, string[]>(
      teamRosters.map((team) => [
        team.teamId,
        [team.headId, ...team.members.map((m) => m.userId), ...team.leads.map((l) => l.userId)]
      ])
    );

    const { now } = this;

    const BATCH_SIZE = 20;
    for (let i = 0; i < projects.length; i += BATCH_SIZE) {
      const batch = projects.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(({ project, timeline }) => {
          return this.generateEventsForProject(
            organizationId,
            project.wbsElement.name,
            workPackagesByProjectId[project.projectId] ?? [],
            timeline,
            creators,
            creatorsFor,
            attendeesFor,
            teams,
            rosterIdsByTeamId,
            eventTypes,
            now
          );
        })
      );
    }

    // the bay dashboard calendar widget's events, relative to today so we have seed data for the next few days
    await Promise.all(
      calendarEventConfigs.map((calendarEventConfig) => {
        const eventType = eventTypes.find((type) => type.name === calendarEventConfig.eventTypeName);
        if (!eventType) throw new Error(`Missing event type for calendar event: ${calendarEventConfig.eventTypeName}`);

        const creator = this.faker.helpers.arrayElement(creatorsFor(eventType));
        return this.prisma.event.create({
          data: calendarEventCreateInput(creator.userId, eventType.eventTypeId, calendarEventConfig, now)
        });
      })
    );

    return {};
  }

  private async generateEventsForProject(
    organizationId: string,
    projectName: string,
    projectWorkPackages: WorkPackageContext[],
    timeline: { start: Date; end: Date },
    creators: UsersOutput['leadership'],
    creatorsFor: (eventType: EventType) => UsersOutput['leadership'],
    attendeesFor: (eventType: EventType) => UsersOutput['members'],
    teams: TeamOutput['teams'],
    rosterIdsByTeamId: Map<string, string[]>,
    eventTypes: ConfigDataOutput['eventTypes'],
    now: Date
  ) {
    if ((timeline.start.getTime() - now.getTime()) / DAY_MS > DAYS_AFTER_NO_EVENT) return;

    const count = generateEventCount(this.faker);
    // Increase the window with about 50 days of padding to account for car switching

    for (let i = 0; i < count; i++) {
      const eventType = this.faker.helpers.arrayElement(eventTypes);
      const creator = this.faker.helpers.arrayElement(creatorsFor(eventType));
      const allUsers = attendeesFor(eventType);
      const { approved, approvalRequiredFromUserId } = generateConflictStatus(this.faker, creators);
      const title = generateEventTitle(this.faker, projectName);

      const availableDays = daysBetween(timeline);
      const offsetDays = generateInitialDateOffset(this.faker, availableDays, timeline.end > now);
      const initialDateScheduled = addDaysToDate(timeline.start, offsetDays);
      const status = generateEventStatus(this.faker, eventType.requiresConfirmation, initialDateScheduled, now);

      const location = generateLocation(this.faker);
      const zoomLink = generateZoomLink(this.faker);
      const description = generateEventDescription(this.faker);
      const questionDocumentLink = generateQuestionDocumentLink(this.faker);
      const dateCreated = generateEventDateCreated(this.faker, initialDateScheduled);

      const requiredMemberIds = eventType.requiredMembers
        ? [
            creator.userId,
            ...this.faker.helpers
              .arrayElements(allUsers, this.faker.number.int({ min: 0, max: 4 }))
              .map((user) => user.userId)
          ]
        : [creator.userId];
      const optionalMemberIds = eventType.optionalMembers
        ? this.faker.helpers
            .arrayElements(
              allUsers.filter((user) => !requiredMemberIds.includes(user.userId)),
              this.faker.number.int({ min: 0, max: 5 })
            )
            .map((user) => user.userId)
        : [];

      const confirmedMemberIds = eventType.requiresConfirmation
        ? status === Event_Status.CONFIRMED
          ? [...requiredMemberIds, ...this.faker.helpers.arrayElements(optionalMemberIds)]
          : [...this.faker.helpers.arrayElements(requiredMemberIds), ...this.faker.helpers.arrayElements(optionalMemberIds)]
        : [];

      // Unused. For reference if later reused.
      const deniedMemberIds: string[] = [];

      // only event types that allow work packages can be linked to them, which createEvent enforces
      const workPackageIds = eventType.workPackage
        ? this.faker.helpers
            .arrayElements(
              projectWorkPackages,
              Math.min(generateEventWorkPackageLinkCount(this.faker), projectWorkPackages.length)
            )
            .map(({ workPackage }) => workPackage.workPackageId)
        : [];

      const event = await this.prisma.event.create({
        data: eventCreateInput(
          eventType,
          title,
          creator.userId,
          eventType.eventTypeId,
          status,
          approved,
          initialDateScheduled,
          location,
          zoomLink,
          description,
          questionDocumentLink,
          requiredMemberIds,
          optionalMemberIds,
          confirmedMemberIds,
          deniedMemberIds,
          dateCreated,
          approvalRequiredFromUserId,
          workPackageIds
        )
      });

      const slotCount = generateScheduleSlotCount(this.faker, title);
      const daysRemaining = daysBetween({ start: initialDateScheduled, end: timeline.end });
      const maxSlots = Math.max(1, Math.floor(daysRemaining / 7));
      const actualSlotCount = Math.min(slotCount, maxSlots);

      for (let s = 0; s < actualSlotCount; s++) {
        const slotDate = addDaysToDate(initialDateScheduled, s * 7);
        const { startTime, endTime } = generateScheduleSlotTimes(this.faker, clampDate(slotDate, timeline));
        await this.prisma.schedule_Slot.create({
          data: scheduleSlotCreateInput(event.eventId, startTime, endTime)
        });
      }

      if (shouldCreateDocument(this.faker)) {
        await this.prisma.document.create({
          data: documentCreateInput(this.faker, event.eventId, creator.userId, dateCreated)
        });
      }

      if (shouldCreateMeetingAttendance(this.faker)) {
        const team = this.faker.helpers.arrayElement(teams);

        // Draw attendees from the team's own roster (members + leads + head) so the
        // attendance-percentage statistics graphs report meaningful values.
        const rosterIds = rosterIdsByTeamId.get(team.teamId) ?? [];

        if (rosterIds.length > 0) {
          const attendeeCount = generateRosterAttendeeCount(this.faker, rosterIds.length);
          const attendees = this.faker.helpers.arrayElements(rosterIds, Math.min(attendeeCount, rosterIds.length));

          await this.prisma.meeting_Attendance.create({
            data: meetingAttendanceCreateInput(
              this.faker,
              organizationId,
              team.teamId,
              creator.userId,
              attendees,
              initialDateScheduled
            )
          });
        }
      }
    }
  }
}
