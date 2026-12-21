import {
  ChangeRequest,
  daysBetween,
  BaseTask,
  wbsPipe,
  calculateEndDate,
  CreateSponsorTask,
  User,
  BaseEvent,
  formatForSlack,
  SlackMentionType,
  Team as SharedTeam,
  TeamJoinRequest,
  formatDateOnly
} from 'shared';
import { Account_Code, Organization, Reimbursement_Product_Other_Reason, Sponsor_Task } from '@prisma/client';
import {
  editMessage,
  getChannelName,
  getUserName,
  getUsersInChannel,
  reactToMessage,
  removeReactionFromMessage,
  replyToMessageInThread,
  sendEphemeralMessage,
  sendMessage
} from '../integrations/slack.js';
import { getUserSlackId, getUserSlackMentionOrName } from './users.utils.js';
import prisma from '../prisma/prisma.js';
import { HttpException } from './errors.utils.js';
import { Change_Request, Team, WBS_Element } from '@prisma/client';
import { UserWithSettings } from './auth.utils.js';
import { usersToSlackPings, userToSlackPing } from './notifications.utils.js';
import { SlackRichTextBlock } from '../services/slack.services.js';
import UsersService from '../services/users.services.js';
import { getWorkPackagesBlockedBy } from './work-packages.utils.js';

interface SlackMessageThread {
  messageInfoId: string;
  channelId: string;
  timestamp: string;
  changeRequestId: string | null;
}

const DEV_TESTING_OVERRIDE = process.env.SEND_SLACK_MESSAGES_IN_DEV === 'true';

export function tryParseJson<T>(value: string): { ok: true; data: T } | { ok: false; error: string } {
  try {
    return { ok: true, data: JSON.parse(value) as T };
  } catch (e: unknown) {
    return { ok: false, error: (e as Error).message };
  }
}

// build the "due" string for the upcoming deadlines slack message
export const buildDueString = (daysUntilDeadline: number): string => {
  if (daysUntilDeadline < 0) return `was due *${daysUntilDeadline * -1} days ago!*`;
  else if (daysUntilDeadline === 0) return `is due today!`;
  return `is due in ${daysUntilDeadline} days!`;
};

// slack rejects a section block whose text is longer than this
const SLACK_SECTION_TEXT_LIMIT = 3000;

/**
 * Splits a message made of separate lines into as few messages as possible that each fit in a slack section block,
 * never splitting a line across messages
 * @param header the text to start the first message with (or every message, if repeatHeader is set)
 * @param lines the lines to split across the messages
 * @param separator the text to join lines with
 * @param repeatHeader whether every message should start with the header, so each one has context on its own
 * @returns the messages to send, in order (empty if there are no lines)
 */
export const splitSlackMessage = (
  header: string,
  lines: string[],
  separator: string,
  repeatHeader: boolean = false
): string[] => {
  const chunkStart = repeatHeader ? header : '';
  const lineLimit = SLACK_SECTION_TEXT_LIMIT - chunkStart.length;
  const messages: string[] = [];
  let current = header;
  let currentHasLines = false;
  lines.forEach((rawLine) => {
    const line = rawLine.slice(0, lineLimit);
    const next = currentHasLines ? current + separator + line : current + line;
    if (next.length <= SLACK_SECTION_TEXT_LIMIT) {
      current = next;
    } else {
      if (currentHasLines) messages.push(current);
      current = chunkStart + line;
    }
    currentHasLines = true;
  });
  if (currentHasLines) messages.push(current);
  return messages;
};

// build the "user" string for the upcoming deadlines slack message
const buildUserString = (lead?: Pick<User, 'firstName' | 'lastName'>, slackId?: string): string => {
  if (lead && slackId) return `<@${slackId}>`;
  if (lead && !slackId)
    return `${lead.firstName} ${lead.lastName} (<https://finishlinebyner.com/settings|set your slack id here>)`;
  return '(no project lead)';
};

type WbsOwner = Pick<User, 'userId' | 'firstName' | 'lastName'>;

export const sendSlackUpcomingDeadlineNotification = async (workPackage: {
  startDate: Date;
  duration: number;
  wbsElement: {
    carNumber: number;
    projectNumber: number;
    workPackageNumber: number;
    name: string;
    lead: WbsOwner | null;
    manager: WbsOwner | null;
  };
  project: { wbsElement: { name: string }; teams: Pick<Team, 'slackId'>[] };
}): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const endDate = calculateEndDate(workPackage.startDate, workPackage.duration);

  const { lead, manager } = workPackage.wbsElement;
  const slackId = lead ? await getUserSlackId(lead?.userId) : undefined;
  const daysUntilDeadline = daysBetween(endDate, new Date());

  const userString = lead ? buildUserString(lead, slackId) : 'No Lead Set';
  const managerString = manager ? buildUserString(manager, await getUserSlackId(manager.userId)) : 'No Manager Set';
  const dueString = buildDueString(daysUntilDeadline);

  const wbsNumber: string = wbsPipe(workPackage.wbsElement);
  const wbsString = `<https://finishlinebyner.com/projects/${wbsNumber}|${wbsNumber}>`;

  const fullMsg = `${userString} ${managerString} ${wbsString}: ${workPackage.project.wbsElement.name} - ${workPackage.wbsElement.name} ${dueString}`;

  const promises = workPackage.project.teams.map(async (team) => await sendMessage(team.slackId, fullMsg));

  await Promise.all(promises);
};

/**
 * Send CR requested review notification to reviewer in Slack
 * @param reviewers the user information of the reviewers
 * @param changeRequest the requested change request to be reviewed
 */
export const sendSlackRequestedReviewNotification = async (
  reviewers: UserWithSettings[],
  changeRequest: ChangeRequest
): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const btnText = `View CR`;
  const changeRequestLink = `https://finishlinebyner.com/change-requests/${changeRequest.crId}`;
  const slackPingMessage = usersToSlackPings(reviewers);
  const fullMsg = `${slackPingMessage} Your review has been requested on CR #${changeRequest.identifier}!`;

  const threads = await prisma.message_Info.findMany({ where: { changeRequestId: changeRequest.crId } });

  threads.forEach((thread) =>
    replyToMessageInThread(thread.channelId, thread.timestamp, fullMsg, changeRequestLink, btnText)
  );
};

/**
 * Send Task assigned notification to assignee on Slack
 * @param slackId the slack id of the assignee
 * @param task the task they were assigned to
 * @param organizationId the organization id of the current user
 */
export const sendSlackTaskAssignedNotification = async (
  slackId: string,
  task: Pick<BaseTask, 'wbsNum' | 'title'>,
  organizationId: string
): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const project = await prisma.wBS_Element.findUnique({ where: { wbsNumber: { ...task.wbsNum, organizationId } } });
  const msg = `You have been assigned to a task: ${task.title} on project ${wbsPipe(task.wbsNum)} - ${project?.name}`;
  const link = `https://finishlinebyner.com/projects/${wbsPipe(task.wbsNum)}/tasks`;
  const linkButtonText = 'View Task';
  await sendMessage(slackId, msg, link, linkButtonText);
};

/**
 * Send a notification to users that a reimbursement request is created on Slack
 * @param requestId the id of the reimbursement request
 * @param submitterId the id of the user who created the reimbursement request
 * @param organizationId the organization id of the current user
 */
export const sendReimbursementRequestCreatedNotificationAndCreateMessageInfo = async (
  requestId: string,
  submitterId: string,
  organizationId: string
): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const reimbursementRequest = await prisma.reimbursement_Request.findUnique({
    where: { reimbursementRequestId: requestId },
    select: {
      identifier: true,
      totalCost: true,
      description: true,
      vendor: {
        select: {
          name: true
        }
      }
    }
  });

  if (!reimbursementRequest) throw new HttpException(500, 'Reimbursement request does not exist!');

  const { identifier, totalCost, description, vendor } = reimbursementRequest;
  const formattedCost = `$${(totalCost / 100).toFixed(2)}`; // convert from cents to dollars and cents

  const msg = `${await getUserSlackMentionOrName(submitterId)} created a reimbursement request for ${formattedCost} at ${vendor.name} (ID#: ${identifier}) 💲`;
  const link = `https://finishlinebyner.com/finance/reimbursement-requests/all-requests/${requestId}`;
  const linkButtonText = 'View Reimbursement Request';

  const financeTeam = await prisma.team.findFirst({
    where: { financeTeam: true, organizationId }
  });

  if (!financeTeam) throw new HttpException(500, 'Finance team does not exist!');

  const messageInfo = await sendMessage(financeTeam.slackId, msg, link, linkButtonText);
  if (!messageInfo) return;

  const createdMessageInfo = await prisma.message_Info.create({
    data: {
      reimbursementRequestId: requestId,
      channelId: messageInfo.channelId,
      timestamp: messageInfo.ts
    }
  });

  const { messageInfoId, channelId, timestamp } = createdMessageInfo;

  // send reimbursement request description in slack thread
  if (description) {
    await sendThreadResponse(
      [{ messageInfoId, channelId, timestamp, changeRequestId: null }],
      `Description: ${description}`
    );
  }
};

/**
 * Send a notification to users that reimbursement request is denied on Slack
 * @param slackId the slack id of the assignee
 * @param denial the denial if the reimbursement request
 */
export const sendReimbursementRequestDeniedNotification = async (slackId: string, requestId: string): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const msg = `Your reimbursement request has been denied.`;
  const link = `https://finishlinebyner.com/finance/reimbursement-requests/all-requests/${requestId}`;
  const linkButtonText = 'View Reimbursement Request';

  await sendMessage(slackId, msg, link, linkButtonText);
};

export const sendThreadResponse = async (threads: SlackMessageThread[], message: string) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  if (threads && threads.length !== 0) {
    const msgs = threads.map((thread) => replyToMessageInThread(thread.channelId, thread.timestamp, message));
    await Promise.all(msgs);
  }
};

export const sendReimbursementRequestPendingFinanceNotification = async (
  threads: SlackMessageThread[],
  assigneeId: string | null
) =>
  await sendThreadResponse(
    threads,
    `${assigneeId ? await getUserSlackMentionOrName(assigneeId) : ''} This Reimbursement Request is now pending finance :moneybag:`
  );

export const sendReimbursementRequestLeadershipApprovedNotification = async (
  threads: SlackMessageThread[],
  approverId: string,
  recipientId: string
) => {
  // Only notify parties if the recipient is different from the approver
  if (approverId === recipientId) return;
  await sendThreadResponse(
    threads,
    `${await getUserSlackMentionOrName(approverId)} has approved this reimbursement request. ${await getUserSlackMentionOrName(recipientId)} you may now purchase the items, add the receipts, and mark the reimbursement request as pending finance.`
  );
};

export const sendReimbursementRequestChangesRequestedNotification = async (threads: SlackMessageThread[], userId: string) =>
  await sendThreadResponse(
    threads,
    `${await getUserSlackMentionOrName(userId)} has requested changes on this reimbursement request, please make the changes and remark as pending finance.`
  );

export const sendSubmittedToSaboNotification = async (threads: SlackMessageThread[]) => {
  await sendThreadResponse(threads, 'This reimbursement request has been submitted to sabo!');
};

export const sendPendingSaboSubmissionNotification = async (
  threads: SlackMessageThread[],
  financeUserId: string,
  pendingSubmissionFromId: string,
  reimbursementRequestId: string
) => {
  await sendThreadResponse(
    threads,
    `${await getUserSlackMentionOrName(financeUserId)} has added this reimbursement request to Concur. ${await getUserSlackMentionOrName(pendingSubmissionFromId)}, please check your email to approve the request in Concur and mark it as submitted on Finishline.`
  );
  const userId = await getUserSlackId(pendingSubmissionFromId);
  if (threads && threads.length !== 0 && userId) {
    const msgs = threads.map((thread) =>
      sendEphemeralMessage(
        thread.channelId,
        thread.timestamp,
        userId,
        'Approve the request on concur and then click the button below to mark it as submitted on Finishline.',
        [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: 'Approve the request on concur and then click the button below to mark it as submitted on Finishline.'
            }
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: '<https://us2.concursolutions.com/home|*Click here to go to concur*>'
            }
          },
          {
            type: 'actions',
            elements: [
              {
                type: 'button',
                text: {
                  type: 'plain_text',
                  text: "✓ I've approved the request on Concur"
                },
                style: 'primary',
                action_id: 'sabo_submitted_confirmation',
                value: JSON.stringify({
                  reimbursementRequestId
                })
              }
            ]
          }
        ]
      )
    );
    await Promise.all(msgs);
  }
};

export const sendSlackEventConfirmNotification = async (
  slackId: string,
  eventId: string,
  eventName: string,
  projectName: string,
  remindUnconfirmed: boolean = false
) => {
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const projectNameNotEmpty = projectName && projectName.trim() !== '';

  let msg = '';
  if (projectNameNotEmpty && remindUnconfirmed) {
    msg = `REMINDER: Please fill out your availability for ${eventName} in project ${projectName}!`;
  } else if (remindUnconfirmed) {
    msg = `REMINDER: Please fill out your availability for ${eventName}!`;
  } else if (projectNameNotEmpty) {
    msg = `You have been invited to ${eventName} in project ${projectName}!`;
  } else {
    msg = `You have been invited to ${eventName}!`;
  }

  const fullLink = isProduction
    ? `https://finishlinebyner.com/calendar/event/${eventId}`
    : `http://localhost:3000/calendar/event/${eventId}`;
  const linkButtonText = 'Confirm Availability';

  await sendMessage(slackId, msg, fullLink, linkButtonText);
};

/**
 * Sends slack notifications to teams for new CRs and returns the messages sent in slack
 *
 * @param team the teams of the cr to notify
 * @param message the message to send to the teams
 * @param crId the cr id
 * @param identifier the cr identifier
 * @returns the channelId and timestamp of the messages sent in slack
 */
export const sendSlackChangeRequestNotification = async (
  team: Pick<Team, 'slackId'>,
  message: string,
  crId: string,
  identifier: number
): Promise<{ channelId: string; ts: string }[]> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return []; // don't send msgs unless in prod
  const msgs: { channelId: string; ts: string }[] = [];
  const fullMsg = `:tada: New Change Request! :tada: ${message}`;
  const fullLink = `https://finishlinebyner.com/cr/${crId}`;
  const btnText = `View CR #${identifier}`;
  const notification = await sendMessage(team.slackId, fullMsg, fullLink, btnText);
  if (notification) msgs.push(notification);

  return msgs;
};

export const sendAndGetSlackCRNotifications = async (
  teams: Pick<Team, 'slackId'>[],
  changeRequest: Change_Request,
  submitter: User,
  wbsElement?: WBS_Element,
  projectWbsName?: string,
  category?: Reimbursement_Product_Other_Reason,
  accoundCode?: Account_Code
) => {
  const notifications: { channelId: string; ts: string }[] = [];
  let message = '';
  switch (changeRequest.type) {
    case 'ACTIVATION':
      message = `${submitter.firstName} ${submitter.lastName} is activating ${wbsElement?.name} in ${projectWbsName}`;
      break;
    case 'STAGE_GATE':
      message = `${submitter.firstName} ${submitter.lastName} is stage gating ${wbsElement?.name} in ${projectWbsName}`;
      break;
    case 'BUDGET':
      message = `${submitter.firstName} ${submitter.lastName} wants to change the budget of ${category ? category.name : accoundCode?.name}`;
      break;
    default:
      message = `${changeRequest.type} CR submitted by ${submitter.firstName} ${submitter.lastName} for the ${projectWbsName} project`;
  }

  const completion: Promise<void>[] = teams.map(async (team) => {
    const sentNotifications: { channelId: string; ts: string }[] = await sendSlackChangeRequestNotification(
      team,
      message,
      changeRequest.crId,
      changeRequest.identifier
    );
    if (sentNotifications) notifications.push(...sentNotifications);
  });
  await Promise.all(completion);

  return notifications;
};

/**
 * Checks whether a user can use the given Slack channel as a notification channel: only
 * allowed if the user's Slack id is a member of the channel, regardless of whether it's
 * public or private.
 * @param slackId the requesting user's Slack id, or undefined if they have none linked
 * @param channelId the Slack channel id to check
 * @returns whether the user is a member of the channel
 */
export const isSlackChannelMember = async (slackId: string | undefined, channelId: string): Promise<boolean> => {
  if (!slackId) return false;

  const members = await getUsersInChannel(channelId);
  return members.includes(slackId);
};

export const buildSlackMentionPrefix = (mention: SlackMentionType, memberSlackIds: string[]): string => {
  if (mention === SlackMentionType.CHANNEL) return '<!channel> ';
  if (memberSlackIds.length > 0) return `${memberSlackIds.map((id) => `<@${id}>`).join(' ')} `;
  return '';
};

export const sendSlackEventNotificationToChannel = async (
  channelId: string,
  message: string
): Promise<{ channelId: string; ts: string }[]> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return []; // don't send msgs unless in prod
  const msgs: { channelId: string; ts: string }[] = [];
  const fullLink = `https://finishlinebyner.com/calendar`;
  const btnText = `View Calendar`;
  const notification = await sendMessage(channelId, message, fullLink, btnText);
  if (notification) msgs.push(notification);

  return msgs;
};

export const sendSlackEventNotification = async (
  team: Pick<Team, 'slackId'>,
  message: string
): Promise<{ channelId: string; ts: string }[]> => sendSlackEventNotificationToChannel(team.slackId, message);

export interface EventNotificationOptions {
  memberSlackIds?: string[];
  mention?: SlackMentionType;
}

export const sendSlackEventNotifications = async (
  teams: Pick<Team, 'slackId'>[],
  event: Pick<BaseEvent, 'eventId' | 'title'>,
  submitter: User,
  workPackageName: string,
  projectName: string,
  options: EventNotificationOptions = {},
  notificationChannelIds: string[] = []
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return []; // don't send msgs unless in prod
  const notifications: { channelId: string; ts: string }[] = [];

  const mentionPrefix = buildSlackMentionPrefix(options.mention ?? SlackMentionType.USER, options.memberSlackIds ?? []);
  const projectNameNotEmpty = projectName && projectName.trim() !== '';

  let message;
  if (workPackageName && projectNameNotEmpty) {
    message = `${mentionPrefix}:spiral_calendar_pad: ${event.title} for *${workPackageName}* is being scheduled by ${submitter.firstName} ${submitter.lastName} in project ${projectName}`;
  } else if (workPackageName) {
    message = `${mentionPrefix}:spiral_calendar_pad: ${event.title} for *${workPackageName}* is being scheduled by ${submitter.firstName} ${submitter.lastName}`;
  } else if (projectNameNotEmpty) {
    message = `${mentionPrefix}:spiral_calendar_pad: ${event.title} is being scheduled by ${submitter.firstName} ${submitter.lastName} in project ${projectName}`;
  } else {
    message = `${mentionPrefix}:spiral_calendar_pad: ${event.title} is being scheduled by ${submitter.firstName} ${submitter.lastName}`;
  }

  const completion: Promise<void>[] = teams.map(async (team) => {
    const sentNotifications: { channelId: string; ts: string }[] = await sendSlackEventNotification(team, message);
    if (sentNotifications) notifications.push(...sentNotifications);
  });

  // Skip any notification channel that's the same Slack channel as one of the teams above, so a
  // channel that's both a team's channel and a selected notification channel is only pinged once
  const teamChannelIds = new Set(teams.map((team) => team.slackId));
  const channelCompletion: Promise<void>[] = notificationChannelIds
    .filter((channelId) => !teamChannelIds.has(channelId))
    .map(async (channelId) => {
      const sentNotifications: { channelId: string; ts: string }[] = await sendSlackEventNotificationToChannel(
        channelId,
        message
      );
      if (sentNotifications) notifications.push(...sentNotifications);
    });

  await Promise.all([...completion, ...channelCompletion]);

  const promises = notifications.map(
    async (notification) =>
      await prisma.message_Info.create({
        data: {
          eventId: event.eventId,
          channelId: notification.channelId,
          timestamp: notification.ts
        },
        include: {
          event: true
        }
      })
  );
  await Promise.all(promises);

  return notifications;
};

export const sendEventUserConfirmationToThread = async (
  threads: SlackMessageThread[],
  submitter: { userSettings: { slackId: string } | null }
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const slackPing = userToSlackPing(submitter);
  const fullMsg = `${slackPing} confirmed their availability!`;
  if (threads && threads.length !== 0) {
    const msgs = threads.map((thread) => replyToMessageInThread(thread.channelId, thread.timestamp, fullMsg));
    await Promise.all(msgs);
  }
};

export const sendEventConfirmationToThread = async (
  threads: SlackMessageThread[],
  submitter: { userSettings: { slackId: string } | null }
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const slackPing = userToSlackPing(submitter);
  const fullMsg = `${slackPing} All of the required attendees have confirmed their availability!`;
  if (threads && threads.length !== 0) {
    const msgs = threads.map((thread) => replyToMessageInThread(thread.channelId, thread.timestamp, fullMsg));
    await Promise.all(msgs);
  }
};

/**
 * Replies in the first of the event's slack threads reminding the given members to confirm their availability
 * @param threads the slack threads of the event's original notifications
 * @param unconfirmedMembers the required members who still haven't confirmed their availability
 */
export const sendEventConfirmationReminderToThread = async (
  threads: SlackMessageThread[],
  unconfirmedMembers: { firstName: string; lastName: string; userSettings: { slackId: string } | null }[]
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  if (!threads || threads.length === 0 || unconfirmedMembers.length === 0) return;

  const pings = unconfirmedMembers.map((member) =>
    member.userSettings?.slackId ? userToSlackPing(member) : `${member.firstName} ${member.lastName}`
  );

  // long member lists are split across replies to fit slack's length limit, each starting with the reminder text
  const messages = splitSlackMessage(
    ':alarm_clock: REMINDER: please confirm your availability for this event! ',
    pings,
    ' ',
    true
  );

  // only one thread is pinged so members aren't mentioned once per channel, and replies are sent in order
  const [thread] = threads;
  for (const message of messages) {
    await replyToMessageInThread(thread.channelId, thread.timestamp, message);
  }
};

export const sendEventScheduledSlackNotif = async (
  threads: SlackMessageThread[],
  event: Pick<BaseEvent, 'title' | 'scheduledTimes' | 'userCreated'> & {
    location: string | null;
    zoomLink: string | null;
    questionDocumentLink: string | null;
    workPackages: { wbsElement: { name: string } }[];
    requiredMembers: { userId: string }[];
    optionalMembers: { userId: string }[];
  },
  beingRescheduled: boolean = false
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const scheduledOrRescheduled = beingRescheduled ? 'rescheduled' : 'scheduled';
  // Get work package names
  const wpNames = event.workPackages.map((wp) => wp.wbsElement.name).join(', ');
  const drName = event.title + (wpNames ? ` (${wpNames})` : '');

  // Get the first scheduled time
  // Fine as temporary fix because only DRs with single slots are sending notifications
  const [firstScheduledTime] = event.scheduledTimes;
  if (!firstScheduledTime) {
    throw new HttpException(400, 'Event has no scheduled times');
  }

  const dateScheduled = firstScheduledTime.startTime;

  if (!dateScheduled) {
    throw new HttpException(400, 'Event scheduled time has no start time');
  }

  const drTime = formatForSlack(dateScheduled);
  const drSubmitter = `${event.userCreated.firstName} ${event.userCreated.lastName}`;

  // Check for online/in-person location
  const zoomLink = event.zoomLink && `on <${event.zoomLink}|Zoom>`;
  const inPersonLocation = event.location && `in ${event.location}`;

  const location = zoomLink && inPersonLocation ? `${inPersonLocation} and ${zoomLink}` : inPersonLocation || zoomLink || '';

  const allMembers = [...event.requiredMembers, ...event.optionalMembers];
  const resolvedSlackIds = await Promise.all(allMembers.map((m) => getUserSlackId(m.userId)));
  const validSlackIds = resolvedSlackIds.filter((id): id is string => !!id);
  const mentionPrefix = buildSlackMentionPrefix(SlackMentionType.USER, validSlackIds);

  const msg =
    `:spiral_calendar_pad: ${event.title} for *${drName}* has been ` +
    scheduledOrRescheduled +
    ` for *${drTime}* ${location} by ${drSubmitter}`;
  const docLink = event.questionDocumentLink ? `<${event.questionDocumentLink}|Doc Link>` : '';
  const threadMsg = `${mentionPrefix}This event has been ` + scheduledOrRescheduled + ` \n` + docLink;

  if (threads && threads.length !== 0) {
    const msgs = threads.map((thread) => editMessage(thread.channelId, thread.timestamp, msg));
    await Promise.all(msgs);
    const threadMsgs = threads.map((thread) => replyToMessageInThread(thread.channelId, thread.timestamp, threadMsg));
    await Promise.all(threadMsgs);
    const reactions = threads.map((thread) => reactToMessage(thread.channelId, thread.timestamp, 'calendar'));
    await Promise.all(reactions);
  }
};

export const sendSlackCRReviewedNotification = async (
  slackId: string,
  crId: string,
  identifier: number,
  comments: string | null
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const msgs: { channelId: string; ts: string }[] = [];
  const fullMsg = `:tada: Your Change Request was just reviewed!${
    comments ? `\n Comments: ${comments}` : ''
  }\nClick the link to view! :tada:`;
  const fullLink = `https://finishlinebyner.com/cr/${crId}`;
  const btnText = `View CR#${identifier}`;
  const notification = await sendMessage(slackId, fullMsg, fullLink, btnText);
  if (notification) msgs.push(notification);

  return Promise.all(msgs);
};

/**
 * Replies and reacts to slack messages with the new change request status
 *
 * @param threads the threads of cr slack notifications to reply/react to
 * @param crId the cr id
 * @param identifier the cr identifier
 * @param approved is the cr approved
 */
export const sendSlackCRStatusToThread = async (
  threads: SlackMessageThread[],
  crId: string,
  identifier: number,
  approved: boolean
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  const fullMsg = `This Change Request was ${approved ? 'approved! :tada:' : 'denied.'} Click the link to view.`;
  const fullLink = `https://finishlinebyner.com/cr/${crId}`;
  const btnText = `View CR#${identifier}`;
  if (threads && threads.length !== 0) {
    const msgs = threads.map((thread) =>
      replyToMessageInThread(thread.channelId, thread.timestamp, fullMsg, fullLink, btnText)
    );
    const reactions = threads.map((thread) =>
      reactToMessage(thread.channelId, thread.timestamp, approved ? 'white_check_mark' : 'x')
    );
    await Promise.all([...msgs, ...reactions]);
  }
};

/**
 * Replies in each of a change request's existing Slack threads that it was edited and resubmitted, pinging the
 * reviewers so they review it again, and removes the decline's "x" reaction so the CR no longer looks declined
 * @param threads the Slack threads the CR was originally posted in
 * @param crId the id of the resubmitted change request
 * @param identifier the CR's identifier, shown on the button
 * @param reviewers the reviewers to ping again
 */
export const sendSlackCRResubmittedToThread = async (
  threads: SlackMessageThread[],
  crId: string,
  identifier: number,
  reviewers: { userSettings: { slackId: string } | null }[]
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  if (!threads || threads.length === 0) return;
  const reviewerPings = reviewers.length > 0 ? ` ${usersToSlackPings(reviewers)} your review has been requested again.` : '';
  const fullMsg = `This Change Request was edited and resubmitted for review! :repeat:${reviewerPings}`;
  const fullLink = `https://finishlinebyner.com/cr/${crId}`;
  const btnText = `View CR#${identifier}`;
  for (const thread of threads) {
    // sendSlackCRStatusToThread reacted with "x" when it was declined, so it looks open again once that's gone
    await removeReactionFromMessage(thread.channelId, thread.timestamp, 'x');
    await replyToMessageInThread(thread.channelId, thread.timestamp, fullMsg, fullLink, btnText);
  }
};

/**
 * Sends Slack notifications for a newly created standard (manual) CR:
 * 1. Initial message to each project team channel
 * 2. Thread reply with the why text and field diff
 * 3. Thread reply tagging the project head(s) and requested reviewer(s)
 * Also stores Message_Info records linking threads to the CR.
 */
export const sendStandardCRCreatedNotification = async (
  cr: Change_Request,
  wbsElementName: string,
  projectWbsName: string,
  submitter: User,
  teams: Team[],
  why: string,
  requestedReviewerId: string | undefined,
  diffText: string
): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return;

  const reviewerSlackId = requestedReviewerId ? await getUserSlackId(requestedReviewerId) : undefined;

  const message =
    wbsElementName !== projectWbsName
      ? `${submitter.firstName} ${submitter.lastName} submitted a change request for ${wbsElementName} in ${projectWbsName}`
      : `${submitter.firstName} ${submitter.lastName} submitted a change request for ${projectWbsName}`;
  const notifications: { channelId: string; ts: string }[] = [];

  await Promise.all(
    teams.map(async (team) => {
      const sent = await sendSlackChangeRequestNotification(team, message, cr.crId, cr.identifier);
      notifications.push(...sent);
    })
  );

  if (notifications.length === 0) return;

  // add message_Info records for the sent notifications so we can link the CR to the slack threads for future replies
  await addSlackThreadsToChangeRequest(cr.crId, notifications);

  // Thread reply: why + diff
  const whyAndDiff = diffText
    ? `*Change Justification:*\n${why}\n\n*Proposed Changes:*\n${diffText}`
    : `*Change Justification:*\n${why}`;
  await Promise.all(notifications.map((n) => replyToMessageInThread(n.channelId, n.ts, whyAndDiff)));

  // Thread reply: tag project head(s) + requested reviewer
  const headSlackIds = (await Promise.all(teams.filter((t) => t.headId).map((t) => getUserSlackId(t.headId!)))).filter(
    (id): id is string => !!id
  );

  // Also include admins
  const admins = await prisma.user.findMany({
    where: {
      roles: {
        some: {
          roleType: { in: ['ADMIN', 'APP_ADMIN'] },
          organizationId: cr.organizationId
        }
      }
    },
    include: { userSettings: true }
  });
  const adminSlackIds = admins.map((a) => a.userSettings?.slackId).filter((id): id is string => !!id);

  const allSlackIds = new Set([...headSlackIds, ...adminSlackIds, ...(reviewerSlackId ? [reviewerSlackId] : [])]);

  if (reviewerSlackId) {
    const reviewMsg = `<@${reviewerSlackId}> Your review has been requested on CR #${cr.identifier}!`;
    const crLink = `https://finishlinebyner.com/cr/${cr.crId}`;
    await Promise.all(
      notifications.map((n) => replyToMessageInThread(n.channelId, n.ts, reviewMsg, crLink, `View CR #${cr.identifier}`))
    );
  }

  // Send the approve button as an ephemeral message to each head and requested reviewer,
  // so only authorized approvers see it. reviewChangeRequest still enforces auth on click.
  const approveBlocks = [
    {
      type: 'section',
      text: { type: 'mrkdwn', text: `Approve CR #${cr.identifier}?` }
    },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Approve Change Request' },
          style: 'primary',
          action_id: 'approve_cr',
          value: JSON.stringify({ crId: cr.crId, organizationId: cr.organizationId, dateSubmitted: cr.dateSubmitted })
        }
      ]
    }
  ];

  await Promise.all(
    notifications.flatMap(async (n) => {
      const membersInChannel = new Set(await getUsersInChannel(n.channelId));
      return [...allSlackIds]
        .filter((slackId) => membersInChannel.has(slackId))
        .map((slackId) => sendEphemeralMessage(n.channelId, n.ts, slackId, `Approve CR #${cr.identifier}?`, approveBlocks));
    })
  );
};

/**
 * Sends an ephemeral "Approve this join request?" Slack message with an approve button to the
 * team head, if they're a member of the team's Slack channel. Leads and admins can still
 * approve/deny from the app, but don't get pinged in Slack. Unlike CRs, there's no prior message
 * to thread this off of, so it's sent as a fresh (non-threaded) ephemeral. Denying (or approving
 * without Slack) still happens in the app -- reviewTeamJoinRequest still enforces real auth on click.
 */
export const sendTeamJoinRequestNotification = async (
  teamJoinRequest: TeamJoinRequest,
  team: SharedTeam,
  organization: Organization
): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return;
  if (!team.slackId) return;

  // only the team head gets the ephemeral DM -- leads and admins can still approve/deny from the app,
  // but don't get pinged in Slack
  const headSlackId = await getUserSlackId(team.head.userId);
  if (!headSlackId) return;

  const allSlackIds = new Set([headSlackId]);

  const membersInChannel = new Set(await getUsersInChannel(team.slackId));

  const messageText = `${teamJoinRequest.user.firstName} ${teamJoinRequest.user.lastName} has requested to join ${team.teamName}. Approve?`;
  const approveBlocks = [
    {
      type: 'section',
      text: { type: 'mrkdwn', text: messageText }
    },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Approve Join Request' },
          style: 'primary',
          action_id: 'approve_team_join_request',
          value: JSON.stringify({
            teamJoinRequestId: teamJoinRequest.teamJoinRequestId,
            organizationId: organization.organizationId
          })
        }
      ]
    }
  ];

  await Promise.all(
    [...allSlackIds]
      .filter((slackId) => membersInChannel.has(slackId))
      .map((slackId) => sendEphemeralMessage(team.slackId, undefined, slackId, messageText, approveBlocks))
  );
};

/**
 * DMs the requester once their team join request has been reviewed, letting them know whether
 * they were approved or denied.
 */
export const sendTeamJoinRequestReviewedNotification = async (
  teamJoinRequest: TeamJoinRequest,
  team: SharedTeam,
  approved: boolean
): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return;

  const requesterSlackId = await getUserSlackId(teamJoinRequest.user.userId);
  if (!requesterSlackId) return;

  const messageText = approved
    ? `Your request to join ${team.teamName} has been approved! Welcome to the team.`
    : `Your request to join ${team.teamName} has been denied.`;

  await sendMessage(requesterSlackId, messageText);
};

/**
 * Adds the relevant slack notifications for a change request to the change request
 *
 * @param crId the change request to add the slack threads to
 * @param notifications the slack threads to add to the change request
 */
export const addSlackThreadsToChangeRequest = async (crId: string, threads: { channelId: string; ts: string }[]) => {
  const promises = threads.map((notification) =>
    prisma.message_Info.create({
      data: {
        changeRequestId: crId,
        channelId: notification.channelId,
        timestamp: notification.ts
      },
      include: {
        changeRequest: true
      }
    })
  );
  await Promise.all(promises);
};

/**
 * Converts a SlackRichTextBlock into a string representation for an announcement.
 * @param block the block of information from slack
 * @returns the string that will be combined with other block's strings to create the announcement
 */
export const blockToString = async (block: SlackRichTextBlock) => {
  switch (block.type) {
    case 'broadcast':
      return '@' + block.range;
    case 'color':
      return block.value ?? '';
    case 'channel':
      //channels are represented as an id, get the name from the slack api
      const channelName: string =
        (await getChannelName(block.channel_id ?? '')) ?? `ISSUE PARSING CHANNEL:${block.channel_id}`;
      return '#' + channelName;
    case 'date':
      return new Date(block.timestamp ?? 0).toISOString();
    case 'emoji':
      //if the emoji is a unicode emoji, convert the unicode to a string,
      //if it is a slack emoji just use the name of the emoji
      if (block.unicode) {
        return String.fromCodePoint(parseInt(block.unicode, 16));
      }
      return 'emoji:' + block.name;
    case 'link':
      if (block.text) {
        return `${block.text}:(${block.url})`;
      }
      return block.url ?? '';
    case 'text':
      return block.text ?? '';
    case 'user':
      //users are represented as an id, get the name of the user from the slack api
      const userName: string = (await getUserName(block.user_id ?? '')) ?? `Unknown User:${block.user_id}`;
      return '@' + userName;
    case 'usergroup':
      return `usergroup:${block.usergroup_id}`;
  }
};

/**
 * Gets the users notified in a specific SlackRichTextBlock.
 * @param block the block that may contain mentioned user/users
 * @param orgainzationId the id of the organization corresponding to this slack channel
 * @param channelId the id of the channel that the block is being sent in
 * @returns an array of prisma user ids of users to be notified
 */
export const blockToMentionedUsers = async (
  block: SlackRichTextBlock,
  organizationId: string,
  channelId: string
): Promise<string[]> => {
  switch (block.type) {
    case 'broadcast':
      switch (block.range) {
        case 'everyone':
          const usersInOrg = await UsersService.getAllOrgUsers(organizationId);
          return usersInOrg.map((user) => user.userId);
        case 'channel':
        case 'here':
          //@here behaves the same as @channel; notifies all the users in that channel
          const slackIds: string[] = await getUsersInChannel(channelId);
          const prismaIds: (string | undefined)[] = await Promise.all(slackIds.map(getUserIdFromSlackId));
          return prismaIds.filter((id): id is string => id !== undefined);
        default:
          return [];
      }
    case 'user':
      const prismaId = await getUserIdFromSlackId(block.user_id ?? '');
      return prismaId ? [prismaId] : [];
    default:
      //only broadcasts and specific user mentions add recievers to announcements
      return [];
  }
};

/**
 * given a slack id, produce the user id of the corresponding user
 * @param slackId the slack id in the settings of the user
 * @returns the user id, or undefined if no users were found
 */
export const getUserIdFromSlackId = async (slackId: string): Promise<string | undefined> => {
  const user = await prisma.user.findFirst({
    where: {
      userSettings: {
        slackId
      }
    }
  });

  if (!user) return undefined;

  return user.userId;
};

export const sendSlackPartReviewRequestNotif = async (
  slackId: string,
  projectName: string,
  partName: string,
  partLink: string
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const msg = `Your review has been requested on part: ${partName} for project: ${projectName}`;
  const link = `https://finishlinebyner.com${partLink}`;
  const linkButtonText = 'View Part';
  await sendMessage(slackId, msg, link, linkButtonText);
};

export const sendSlackPartAssignmentNotif = async (
  slackId: string,
  projectName: string,
  partName: string,
  partLink: string
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const msg = `You have been assigned to part: ${partName} on project: ${projectName}`;
  const link = `https://finishlinebyner.com${partLink}`;
  const linkButtonText = 'View Part';
  await sendMessage(slackId, msg, link, linkButtonText);
};

/**
 * Sends a notification to the assignee of a sponsor task
 * @param assignee the user to notify
 * @param sponsorTask the sponsor task to notify about
 * @param sponsor the name of the sponsor
 */
export const notifySponsorTaskAssignee = async (
  assignee: UserWithSettings,
  sponsorTask: Sponsor_Task | CreateSponsorTask,
  sponsor: string
) => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod
  if (!assignee.userSettings?.slackId) return;

  const msg = `You have been assigned a task for ${sponsor}: ${sponsorTask.notes}`;
  const link = `https://finishlinebyner.com/finance/companies/sponsors`;
  const linkButtonText = `View Tasks for ${sponsor}`;
  await sendMessage(assignee.userSettings?.slackId, msg, link, linkButtonText);
};

/**
 *
 * Sends a message to team channels that are associated with the work package
 * and notifies leads and manager in that message. This message is only sent
 * if the work package is scheduled to start more days apart than the
 * accepted threshold.
 *
 * @param teams The teams to notify
 * @param leadId The work package's lead
 * @param managerId The work package's manager
 * @param newStartDate The new planned starting date for the work package
 * @param oldStartDate The previous planned starting date for the work package
 * @param wbsString The wbs number as a string type
 * @param name Name of the work package
 */
export const sendActivationStartDateChangedNotification = async (
  teams: Pick<Team, 'slackId'>[],
  leadId: string = '',
  managerId: string = '',
  newStartDate: Date,
  oldStartDate: Date,
  wbsString: string,
  name: string
) => {
  const leadIdPing = (await getUserSlackMentionOrName(leadId)) || '';
  const managerIdPing = (await getUserSlackMentionOrName(managerId)) || '';

  const newStartDateString = newStartDate.toDateString();
  const oldStartDateString = oldStartDate.toDateString();

  const message =
    leadIdPing +
    ' ' +
    managerIdPing +
    ' The start date for ' +
    name +
    ' has been changed from ' +
    oldStartDateString +
    ' to ' +
    newStartDateString +
    '.\n';
  const link = `https://finishlinebyner.com/projects/${wbsString}`;
  const linkButtonText = 'Change Work Package';

  await Promise.all(teams.map((team) => sendMessage(team.slackId, message, link, linkButtonText)));
};

/**
 * The Slack channel that is always available for notifications in development, if configured
 */
export const getDevNotificationChannelId = (): string | undefined =>
  process.env.NODE_ENV === 'development' ? process.env.SLACK_DEV_CHANNEL_ID : undefined;

/**
 * A work package whose timeline changed: what it was and what it is now
 */
export interface WorkPackageTimelineChange {
  wbsElementId: string;
  organizationId: string;
  name: string;
  wbsNum: { carNumber: number; projectNumber: number; workPackageNumber: number };
  oldStartDate: Date;
  oldDuration: number;
  newStartDate: Date;
  newDuration: number;
}

const timelineString = (startDate: Date, duration: number) =>
  `${formatDateOnly(startDate)} - ${formatDateOnly(calculateEndDate(startDate, duration))}`;

/**
 * Tells the work packages directly blocked by a work package that its timeline changed. Each blocked work package gets
 * a message in its teams' channels, pinging its lead, its manager and its teams' heads and leads. Work packages further
 * down the chain are told when the blocked ones change their own timelines.
 * @param change the work package whose timeline changed, with its old and new timeline
 */
export const sendCascadeTimelineChangeNotification = async (change: WorkPackageTimelineChange): Promise<void> => {
  if (process.env.NODE_ENV !== 'production' && !DEV_TESTING_OVERRIDE) return; // don't send msgs unless in prod

  const timelineChanged =
    change.oldStartDate.getTime() !== change.newStartDate.getTime() || change.oldDuration !== change.newDuration;
  if (!timelineChanged) return;

  const { workPackages } = await getWorkPackagesBlockedBy(change.wbsElementId, change.organizationId);
  if (workPackages.length === 0) return;

  const changedWbs = wbsPipe(change.wbsNum);
  const oldTimeline = timelineString(change.oldStartDate, change.oldDuration);
  const newTimeline = timelineString(change.newStartDate, change.newDuration);

  for (const workPackage of workPackages) {
    // people without a slack id can't be pinged
    const mentions = workPackage.recipients
      .filter((recipient) => recipient.userSettings?.slackId)
      .map(userToSlackPing)
      .join(' ');

    const affectedWbs = wbsPipe(workPackage.wbsNum);
    const message =
      `${mentions ? mentions + ' ' : ''}:warning: *${change.name}* (${changedWbs}) changed its timeline from ` +
      `${oldTimeline} to ${newTimeline}. *${workPackage.name}* (${affectedWbs}) depends on it, ` +
      `so check whether its timeline needs to change too.`;
    const link = `https://finishlinebyner.com/projects/${affectedWbs}`;

    for (const channelId of workPackage.slackChannelIds) {
      await sendMessage(channelId, message, link, `View WP#${affectedWbs}`);
    }
  }
};

/**
 * A node in a Slack rich_text block: either a container (rich_text, rich_text_section, rich_text_list,
 * rich_text_quote, rich_text_preformatted) holding more nodes, or an inline element such as text or a user mention.
 */
export type SlackRichTextNode = Omit<SlackRichTextBlock, 'type'> & {
  type: string;
  elements?: SlackRichTextNode[];
  // date elements carry the text Slack shows when it can't format the date
  fallback?: string;
};

const SLACK_INLINE_RICH_TEXT_TYPES = new Set<string>([
  'broadcast',
  'color',
  'channel',
  'date',
  'emoji',
  'link',
  'text',
  'user',
  'usergroup'
]);

/**
 * Turns one node of a Slack rich_text block into readable text, resolving user and channel mentions to names.
 * @param node the node to convert, a container or an inline element
 * @param ignoredUserId a Slack user whose mentions are left out, like the bot being tagged
 * @returns the text the node displays as in Slack
 */
const richTextNodeToString = async (node: SlackRichTextNode, ignoredUserId?: string): Promise<string> => {
  if (node.elements) {
    const parts = await Promise.all(node.elements.map((child) => richTextNodeToString(child, ignoredUserId)));
    // list items and the sections of a block are separate; a section's own pieces run together
    return parts.join(node.type === 'rich_text' || node.type === 'rich_text_list' ? ' ' : '');
  }

  if (node.type === 'user' && node.user_id === ignoredUserId) return '';
  // blockToString prefixes custom emoji with "emoji:" and keeps only the first code point of
  // multi-code-point emoji like flags and skin tones, which reads poorly on a TV
  if (node.type === 'emoji') {
    if (!node.unicode) return `:${node.name}:`;
    return String.fromCodePoint(...node.unicode.split('-').map((codePoint) => parseInt(codePoint, 16)));
  }
  if (node.type === 'link') return node.text ?? node.url ?? '';
  // slack date timestamps are in seconds, which blockToString reads as milliseconds.
  // the backend has no idea where the reader is, so the date is shown in the bay's timezone
  if (node.type === 'date') {
    if (node.fallback) return node.fallback;
    if (node.timestamp === undefined) return '';
    return new Date(node.timestamp * 1000).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'America/New_York'
    });
  }
  if (!SLACK_INLINE_RICH_TEXT_TYPES.has(node.type)) return '';

  return (await blockToString(node as SlackRichTextBlock)) ?? '';
};

/**
 * Turns the rich_text blocks of a Slack message into readable text.
 * @param blocks the message's blocks, any that aren't rich_text are skipped
 * @param ignoredUserId a Slack user whose mentions are left out, like the bot being tagged
 * @returns the message's text
 */
export const slackRichTextToString = async (blocks: SlackRichTextNode[], ignoredUserId?: string): Promise<string> => {
  const richTextBlocks = blocks.filter((block) => block.type === 'rich_text');
  const parts = await Promise.all(richTextBlocks.map((block) => richTextNodeToString(block, ignoredUserId)));
  return parts.join(' ');
};

/**
 * Turns the raw text of a Slack message into readable text, for messages that come without rich_text blocks.
 * Slack writes mentions and links as <id|label> and escapes &, < and > as HTML entities.
 * Labelled markup becomes its label, @here/@channel/@everyone and bare links stay readable,
 * and unlabelled user and channel mentions are dropped since resolving them needs the rich_text blocks.
 * @param text the message's raw text
 * @returns the message's text
 */
export const slackMarkupToString = (text: string): string =>
  text
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, '@$1')
    .replace(/<[^|>]*\|([^>]*)>/g, '$1')
    .replace(/<((?:https?|mailto):[^>]*)>/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/**
 * Turns the text Slack sends with a slash command into a plain, single-line message.
 * Line breaks are collapsed since the small bay dashboard widget only fits two lines.
 * @param text the text typed after the command
 * @returns the readable message, empty if nothing but whitespace was typed
 */
export const slackCommandTextToMessage = (text: string): string => slackMarkupToString(text).replace(/\s+/g, ' ').trim();
