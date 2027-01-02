import prisma from '../prisma/prisma.js';
import {
  TaskWithAssignees,
  endOfDayTomorrow,
  startOfDayTomorrow,
  startOfTodayEST,
  startOfTomorrowEST,
  usersToSlackPings,
  EventWithAttendees,
  getEventChannelIds
} from '../utils/notifications.utils.js';
import { sendMessage } from '../integrations/slack.js';
import { isOnLeadCalendar } from '../utils/calendar.utils.js';
import { daysBetween, wbsPipe, formatTimeForSlack, calculateEndDate, isWithinBuffer } from 'shared';
import {
  buildDueString,
  sendEventConfirmationReminderToThread,
  sendThreadResponse,
  splitSlackMessage
} from '../utils/slack.utils.js';
import WorkPackagesService from './work-packages.services.js';
import { addWeeksToDate } from 'shared';
import { HttpException } from '../utils/errors.utils.js';
import { Conflict_Status, Event_Status, Reimbursement_Status_Type } from '@prisma/client';
import { scheduleTimesTransformer } from '../transformers/calendar.transformer.js';
import { globalTasksUrl } from '../utils/urls.utils.js';
import { wbsNumOf } from '../utils/utils.js';

export default class NotificationsService {
  static async sendDailySlackNotifications() {
    await NotificationsService.sendEventSlackNotifications();
    await NotificationsService.sendEventConfirmationReminders();
    await NotificationsService.sendTaskDeadlineSlackNotifications();
    await NotificationsService.sendWorkPackageDeadlineSlackNotifications();
    await NotificationsService.sendSponsorTaskNotifications();
    await NotificationsService.sendPendingSaboSubmissionNotifications();
  }

  /**
   * Sends the task deadline slack notifications for all tasks with a deadline of tomorrow or before that are not done
   */
  static async sendTaskDeadlineSlackNotifications() {
    const endOfDay = endOfDayTomorrow();

    if (endOfDay.getUTCDay() === 0 || endOfDay.getUTCDay() === 2 || endOfDay.getUTCDay() === 4) return;

    const tasks = await prisma.task.findMany({
      where: {
        deadline: {
          lt: endOfDay
        },
        status: {
          not: 'DONE'
        },
        dateDeleted: null
      },
      orderBy: {
        deadline: 'asc' // earliest (most overdue) first
      },
      include: {
        assignees: {
          include: {
            userSettings: true,
            teamsAsHead: true,
            teamsAsLead: true,
            teamsAsMember: true
          }
        },
        wbsElement: {
          include: {
            project: { include: { teams: true } }
          }
        }
      }
    });

    const teamTaskMap = new Map<string, TaskWithAssignees[]>();

    // group tasks due by team in a map
    tasks.forEach((task) => {
      const teamSlackIds = task.wbsElement.project?.teams.map((team) => team.slackId) ?? [];

      teamSlackIds.forEach((teamSlackId) => {
        const currentTasks = teamTaskMap.get(teamSlackId);
        if (currentTasks) {
          currentTasks.push(task);
          teamTaskMap.set(teamSlackId, currentTasks);
        } else {
          teamTaskMap.set(teamSlackId, [task]);
        }
      });
    });

    // send the notifications to each team for their respective tasks sorted by deadline
    const promises = Array.from(teamTaskMap).map(async ([slackId, tasks]) => {
      const taskLines = tasks
        .sort((a, b) => a.deadline!.getTime() - b.deadline!.getTime())
        .map((task) => {
          // prisma call earlier allows the forced unwrap (deadline is guaranteed to be a non-null value)
          const todayMidnightUTC = new Date(new Date().setUTCHours(0, 0, 0, 0));
          const daysUntilDeadline = daysBetween(task.deadline!, todayMidnightUTC);

          return `${usersToSlackPings(task.assignees ?? [])} <https://finishlinebyner.com/projects/${wbsPipe(
            task.wbsElement
          )}/tasks|${task.title}> ${buildDueString(daysUntilDeadline)} in project ${task.wbsElement?.name}`;
        });

      // link to the global task board filtered to the distinct projects of the tasks in this message
      const projectWbsNums = Array.from(
        new Map(tasks.map((task) => [wbsPipe(task.wbsElement), wbsNumOf(task.wbsElement)])).values()
      );

      // long task lists are split across messages to fit slack's length limit, with the link on the last one
      const messages = splitSlackMessage(
        ':sparkles: :pepe-coop: UPCOMING TASK DEADLINES :pepe-coop: :sparkles: \n\n\n',
        taskLines,
        '\n\n'
      );

      // sent one at a time so the messages stay in order in the channel
      for (const [index, message] of messages.entries()) {
        const isLastMessage = index === messages.length - 1;
        await sendMessage(
          slackId,
          message,
          isLastMessage ? globalTasksUrl({ projectWbsNums }) : undefined,
          isLastMessage ? 'View Tasks on Task Board' : undefined
        );
      }
    });

    await Promise.all(promises);
  }

  /**
   * Sends the work package deadline slack notifications for all work packages with a deadline of next week
   */
  static async sendWorkPackageDeadlineSlackNotifications() {
    const date = new Date();
    if (date.getDay() === 1) {
      const nextWeek = addWeeksToDate(date, 1);
      const today = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
      const ADMIN = process.env.ADMIN_USER_ID;
      const admin = await prisma.user.findUnique({ where: { userId: ADMIN } });
      if (!admin) throw new HttpException(404, 'Admin user not found');
      const organizations = await prisma.organization.findMany();
      for (const organization of organizations) {
        const upcomingWorkPackages = await WorkPackagesService.getUpcomingDeadlineWorkPackages(
          admin,
          nextWeek,
          organization
        );
        // the daily deadline job already messages about work packages ending yesterday, today, or tomorrow,
        const notInDailyReminder = upcomingWorkPackages.filter(
          (wp) => !isWithinBuffer(today, calculateEndDate(wp.startDate, wp.duration), 1)
        );
        await WorkPackagesService.sendUpcomingDeadlineNotifications(notInDailyReminder);
      }
    }
  }

  /**
   * Sends the daily work package start and end date reminders for every organization
   */
  static async sendDailyWorkPackageDeadlineNotifications() {
    const organizations = await prisma.organization.findMany();
    for (const organization of organizations) {
      await WorkPackagesService.sendWorkPackageDeadlineNotifications(organization);
    }
  }

  /**
   * Sends Slack notifications for all events scheduled for today whose event type has sendSlackNotifications enabled
   */
  static async sendEventSlackNotifications() {
    const endOfToday = startOfTomorrowEST();
    const startOfToday = startOfTodayEST();

    const events = await prisma.event.findMany({
      where: {
        status: 'SCHEDULED',
        dateDeleted: null,
        scheduledTimes: {
          some: {
            AND: [{ endTime: { gte: startOfToday } }, { startTime: { lte: endOfToday } }]
          }
        },
        eventType: {
          sendSlackNotifications: true
        }
      },
      include: {
        requiredMembers: { include: { userSettings: true } },
        optionalMembers: { include: { userSettings: true } },
        userCreated: { include: { userSettings: true } },
        scheduledTimes: true,
        teams: true,
        eventType: { include: { calendars: { select: { isLeadCalendar: true } } } },
        workPackages: {
          include: {
            wbsElement: true,
            project: {
              include: {
                teams: true,
                wbsElement: true
              }
            }
          }
        }
      }
    });

    const eventTeamMap = new Map<string, EventWithAttendees[]>();

    events.forEach((event) => {
      // Collect unique Slack channel IDs: standalone notification channels on the event,
      // teams directly on the event, then teams of the event's work packages
      const channelIds = getEventChannelIds(event, isOnLeadCalendar(event.eventType));

      const attendees = event.requiredMembers
        .concat(event.optionalMembers)
        .concat(event.userCreated)
        .filter((user, index, arr) => arr.findIndex((other) => other.userId === user.userId) === index);

      channelIds.forEach((channelId) => {
        const currentEvents = eventTeamMap.get(channelId);
        const eventWithAttendees = {
          ...event,
          attendees,
          scheduledTimes: event.scheduledTimes.map(scheduleTimesTransformer)
        };

        if (currentEvents) {
          currentEvents.push(eventWithAttendees);
        } else {
          eventTeamMap.set(channelId, [eventWithAttendees]);
        }
      });
    });

    // Send the notifications to each channel for its respective events
    const promises = Array.from(eventTeamMap).map(async ([slackId, events]) => {
      const messageBlock = events
        .map((event) => {
          const zoomLink = event.zoomLink ? `<${event.zoomLink}|Zoom Link>\n` : '';
          const questionDocLink = event.questionDocumentLink ? `<${event.questionDocumentLink}|Question Doc Link>\n` : '';

          const workPackageNames = event.workPackages.map((wp) => wp.wbsElement.name).join(', ');
          const workPackagesPart = workPackageNames ? ` (${workPackageNames})` : '';

          // Get the earliest scheduled start time for display
          const [earliestSlot] = event.scheduledTimes
            .filter((slot) => slot.startTime)
            .sort((a, b) => new Date(a.startTime!).getTime() - new Date(b.startTime!).getTime());
          const timeDisplay = earliestSlot ? formatTimeForSlack(new Date(earliestSlot.startTime!)) : 'TBD';

          return (
            `${usersToSlackPings(event.attendees ?? [])} *${event.eventType.name}*: ${event.title}${workPackagesPart} ` +
            `will be having an event today at ${timeDisplay} ET! ` +
            zoomLink +
            questionDocLink
          );
        })
        .join('\n\n');

      // messageBlock will be empty if there are events with no attendees
      if (messageBlock !== '')
        await sendMessage(slackId, ':calendar: :clock9: Upcoming Events! :clock9: :calendar: \n\n\n' + messageBlock);
    });

    await Promise.all(promises);
  }

  /**
   * Replies in each unconfirmed event's slack threads, pinging the required members who haven't confirmed their availability yet.
   * Only reminds for events that haven't been scheduled, were created more than a day ago (so members aren't pinged right away),
   * and whose initial week (the week members fill out availability for) started less than a week ago.
   */
  static async sendEventConfirmationReminders() {
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const events = await prisma.event.findMany({
      where: {
        status: Event_Status.UNCONFIRMED,
        dateCreated: { lte: oneDayAgo },
        initialDateScheduled: { gt: oneWeekAgo },
        approved: { in: [Conflict_Status.NO_CONFLICT, Conflict_Status.APPROVED] },
        dateDeleted: null,
        eventType: {
          dateDeleted: null,
          requiresConfirmation: true,
          sendSlackNotifications: true
        },
        notificationSlackThreads: { some: {} }
      },
      select: {
        notificationSlackThreads: { orderBy: { timestamp: 'asc' } },
        requiredMembers: {
          select: { userId: true, firstName: true, lastName: true, userSettings: { select: { slackId: true } } }
        },
        confirmedMembers: { select: { userId: true } }
      }
    });

    const promises = events.map(async (event) => {
      const confirmedMemberIds = new Set(event.confirmedMembers.map((member) => member.userId));
      const unconfirmedMembers = event.requiredMembers.filter((member) => !confirmedMemberIds.has(member.userId));
      await sendEventConfirmationReminderToThread(event.notificationSlackThreads, unconfirmedMembers);
    });

    await Promise.all(promises);
  }

  /**
   * Sends the sponsor task slack notifications for all tasks with a notify date of today
   */
  static async sendSponsorTaskNotifications() {
    const startOfToday = new Date(new Date().setUTCHours(0, 0, 0, 0));
    const endOfToday = startOfDayTomorrow();
    const sponsorTasks = await prisma.sponsor_Task.findMany({
      where: {
        notifyDate: {
          not: null,
          gte: startOfToday,
          lt: endOfToday
        },
        dateDeleted: null,
        assigneeUserId: {
          not: null
        }
      },
      include: {
        assignee: { include: { userSettings: true } }
      }
    });

    const promises = sponsorTasks.map(async (sponsorTask) => {
      const slackMention = sponsorTask.assignee?.userSettings?.slackId
        ? `<@${sponsorTask.assignee.userSettings.slackId}>`
        : '';

      if (sponsorTask.sponsorId) {
        const sponsor = await prisma.sponsor.findUnique({
          where: { sponsorId: sponsorTask.sponsorId }
        });

        if (!sponsor) return;

        const organization = await prisma.organization.findUnique({
          where: { organizationId: sponsor.organizationId ?? undefined }
        });

        if (!organization) return;

        const message = `${slackMention} Reminder for your task for ${sponsor.name}: ${sponsorTask.notes}`;

        if (organization.sponsorshipNotificationsSlackChannelId) {
          await sendMessage(
            organization.sponsorshipNotificationsSlackChannelId,
            message,
            `finishlinebyner.com/finance/companies/sponsors/${sponsor.sponsorId}`,
            `View Tasks for ${sponsor.name}`
          );
        }
      } else if (sponsorTask.prospectiveSponsorId) {
        const prospectiveSponsor = await prisma.prospective_Sponsor.findUnique({
          where: { prospectiveSponsorId: sponsorTask.prospectiveSponsorId }
        });

        if (!prospectiveSponsor) return;

        const organization = await prisma.organization.findUnique({
          where: { organizationId: prospectiveSponsor.organizationId }
        });

        if (!organization) return;

        const message = `${slackMention} Reminder for your task for prospective sponsor ${prospectiveSponsor.organizationName}: ${sponsorTask.notes}`;

        if (organization.sponsorshipNotificationsSlackChannelId) {
          await sendMessage(
            organization.sponsorshipNotificationsSlackChannelId,
            message,
            `finishlinebyner.com/finance/companies/sponsors`,
            `View Prospective Sponsors`
          );
        }
      }
    });

    await Promise.all(promises);
  }

  static async sendPendingSaboSubmissionNotifications() {
    const rrsPendingSaboSubmission = await prisma.reimbursement_Request.findMany({
      where: {
        dateDeleted: null,
        AND: [
          {
            reimbursementStatuses: {
              some: {
                type: Reimbursement_Status_Type.PENDING_SABO_SUBMISSION
              }
            }
          },
          {
            reimbursementStatuses: {
              none: {
                type: Reimbursement_Status_Type.SABO_SUBMITTED
              }
            }
          },
          {
            reimbursementStatuses: {
              none: {
                type: Reimbursement_Status_Type.DENIED
              }
            }
          }
        ]
      },
      include: {
        reimbursementStatuses: true,
        notificationSlackThreads: true,
        receiptPictures: true
      }
    });
    const promises = rrsPendingSaboSubmission.map(async (rr) => {
      const dateMarkedPendingSaboSubmission = rr.reimbursementStatuses.find(
        (status) => status.type === Reimbursement_Status_Type.PENDING_SABO_SUBMISSION
      )?.dateCreated;
      // Only send notification if it has been more than 24 hours since marked pending SABO submission
      if (dateMarkedPendingSaboSubmission && dateMarkedPendingSaboSubmission.getTime() <= Date.now() - 24 * 60 * 60 * 1000) {
        await sendThreadResponse(
          rr.notificationSlackThreads,
          `This Reimbursement Request is still pending SABO submission. Please submit to SABO and mark as submitted on Finishline as soon as possible.`
        );
      }
    });

    await Promise.all(promises);
  }
}
