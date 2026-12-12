import { Organization } from '@prisma/client';
import {
  getChannelInfo,
  getChannelName,
  getUserName,
  getWorkspaceId,
  postMessageToChannel,
  reactToMessage,
  sendEphemeralMessage
} from '../integrations/slack.js';
import AnnouncementService from './announcement.services.js';
import {
  BAY_DASHBOARD_SLACK_MENTION_KEYWORD,
  BAY_DASHBOARD_SLACK_MENTION_MAX_LENGTH,
  ReimbursementStatusType
} from 'shared';
import prisma from '../prisma/prisma.js';
import {
  blockToMentionedUsers,
  blockToString,
  extractBayDashboardMessage,
  SlackRichTextNode,
  slackMarkupToString,
  slackRichTextToString
} from '../utils/slack.utils.js';
import BayDashboardService from './bay-dashboard.services.js';
import { getFrontendBaseUrl } from '../utils/urls.utils.js';
import {
  AccessDeniedAdminOnlyException,
  AccessDeniedException,
  HttpException,
  InvalidOrganizationException,
  NotFoundException
} from '../utils/errors.utils.js';
import ReimbursementRequestService from './reimbursement-requests.services.js';
import ChangeRequestsService from './change-requests.services.js';
import TeamsService from './teams.services.js';
import { userTransformer } from '../transformers/user.transformer.js';
import { getUserQueryArgs } from '../prisma-query-args/user.query-args.js';
import { isAdmin, User } from 'shared';
import { userHasPermission } from '../utils/users.utils.js';

/**
 * Represents a slack event for a message in a channel.
 */
export interface SlackMessageEvent {
  type: 'message';
  subtype?: string;
  channel: string;
  event_ts: string;
  channel_type: string;
  [key: string]: any;
}

/**
 * Represents a slack message event for a standard sent message.
 */
export interface SlackMessage extends SlackMessageEvent {
  user: string;
  client_msg_id: string;
  text: string;
  blocks: {
    type: string;
    block_id: string;
    elements: any[];
  }[];
}

/**
 * Represents a slack message event for a deleted message.
 */
export interface SlackDeletedMessage extends SlackMessageEvent {
  subtype: 'message_deleted';
  previous_message: SlackMessage;
}

/**
 * Represents a slack message event for an edited message.
 */
export interface SlackUpdatedMessage extends SlackMessageEvent {
  subtype: 'message_changed';
  message: SlackMessage;
  previous_message: SlackMessage;
}

/**
 * Represents a block of information within a message. These blocks with an array
 * make up all the information needed to represent the content of a message.
 */
export interface SlackRichTextBlock {
  type: 'broadcast' | 'color' | 'channel' | 'date' | 'emoji' | 'link' | 'text' | 'user' | 'usergroup';
  range?: string;
  value?: string;
  channel_id?: string;
  timestamp?: number;
  name?: string;
  unicode?: string;
  url?: string;
  text?: string;
  user_id?: string;
  usergroup_id?: string;
}

/**
 * Represents a Slack block action body structure.
 * The general structure is validated in routes, while action-specific fields
 * (action_id and value format) are validated in controllers.
 */
export interface SlackBlockActionBody {
  type: 'block_actions';
  user: {
    id: string;
    username: string;
    name: string;
    team_id: string;
  };
  api_app_id: string;
  token: string;
  container: {
    type: string;
    message_ts: string;
    channel_id: string;
    is_ephemeral: boolean;
    thread_ts?: string; // Optional - if present, the message is in a thread
  };
  trigger_id: string;
  team: {
    id: string;
    domain: string;
  };
  enterprise: null | {
    id: string;
    name: string;
  };
  is_enterprise_install: boolean;
  channel: {
    id: string;
    name: string;
  };
  state: {
    values: Record<string, any>;
  };
  response_url: string;
  actions: Array<{
    action_id: string; // Validated in controller, not routes
    block_id: string;
    text?: any;
    value: string; // Validated for format in controller, not routes
    style?: string;
    type: string;
    action_ts: string;
  }>;
}

/**
 * Represents the parsed value from a SABO submission action
 */
export interface SaboSubmissionActionValue {
  reimbursementRequestId: string;
}

/**
 * Represents the parsed value from a CR approval action
 */
export interface CrApprovalActionValue {
  crId: string;
}

/**
 * Represents the parsed value from a team join request approval action
 */
export interface TeamJoinRequestApprovalActionValue {
  teamJoinRequestId: string;
}

/**
 * Represents a slack app_mention event, sent when someone tags the bot in a channel it's in.
 */
export interface SlackAppMentionEvent {
  type: 'app_mention';
  // missing for some bot and system messages
  user?: string;
  bot_id?: string;
  text: string;
  ts: string;
  channel: string;
  thread_ts?: string;
  blocks?: SlackRichTextNode[];
}

/**
 * Privately replies to the person who tagged the bot, in the thread they tagged it in if there is one.
 * A failed reply is logged rather than thrown, since the reply is only feedback.
 */
const replyToBayDashboardMention = async (event: { channel: string; thread_ts?: string; user: string }, text: string) => {
  try {
    await sendEphemeralMessage(event.channel, event.thread_ts, event.user, text, [
      { type: 'section', text: { type: 'mrkdwn', text } }
    ]);
  } catch (error: unknown) {
    console.error('Failed to reply to bay dashboard mention:', error);
  }
};

/**
 * What a message tagging the bot means for the bay dashboard: not meant for it, meant for it but not postable
 * (with the reason to tell the sender), or the message to show.
 */
type BayDashboardMentionText =
  | { status: 'not-for-dashboard' }
  | { status: 'invalid'; reply: string }
  | { status: 'valid'; message: string };

/**
 * Reads the bay dashboard message out of a Slack message tagging the bot, applying the same rules to new and edited messages.
 * @param message the Slack message's text and blocks
 * @param botUserId the Slack user id of the bot, whose mention is left out of the message
 * @returns whether the message posts to the bay dashboard, and what it posts or why it can't
 */
const readBayDashboardMention = async (
  message: { text?: string; blocks?: SlackRichTextNode[] },
  botUserId?: string
): Promise<BayDashboardMentionText> => {
  const text = message.blocks?.length
    ? await slackRichTextToString(message.blocks, botUserId)
    : slackMarkupToString(message.text ?? '');

  const extracted = extractBayDashboardMessage(text);
  if (extracted === undefined) return { status: 'not-for-dashboard' };

  if (!extracted) {
    return {
      status: 'invalid',
      reply: `To post to the bay dashboard, tag me with \`${BAY_DASHBOARD_SLACK_MENTION_KEYWORD}\` followed by your message.`
    };
  }

  if (extracted.length > BAY_DASHBOARD_SLACK_MENTION_MAX_LENGTH) {
    return {
      status: 'invalid',
      reply: `Your message is ${extracted.length} characters, but the bay dashboard only fits ${BAY_DASHBOARD_SLACK_MENTION_MAX_LENGTH}. Please shorten it and try again.`
    };
  }

  return { status: 'valid', message: extracted };
};

export default class SlackServices {
  /**
   * Handles the Slack button click for marking a reimbursement request as SABO submitted.
   * This performs the business logic for processing the SABO submission confirmation.
   *
   * @param userSlackId The Slack user ID of the user who clicked the button
   * @param teamSlackId The Slack team ID (workspace ID) where the action occurred
   * @param reimbursementRequestId The ID of the reimbursement request to mark as submitted
   * @param interactiveMessageTs The timestamp of the interactive message (to delete after processing)
   */
  static async handleSaboSubmittedAction(userSlackId: string, reimbursementRequestId: string): Promise<void> {
    // Find the user by their slack ID
    const user = await prisma.user.findFirst({
      where: {
        userSettings: {
          slackId: userSlackId
        }
      }
    });

    if (!user) {
      console.error('User not found for slack ID:', userSlackId);
      throw new NotFoundException('User', userSlackId);
    }

    // Find the reimbursement request
    const reimbursementRequest = await prisma.reimbursement_Request.findUnique({
      where: {
        reimbursementRequestId
      },
      include: {
        organization: true,
        reimbursementStatuses: true,
        notificationSlackThreads: true
      }
    });

    if (!reimbursementRequest) {
      throw new NotFoundException('Reimbursement Request', reimbursementRequestId);
    }

    // Verify that the user's organization matches the reimbursement request's organization
    const userOrganization = await prisma.user.findFirst({
      where: {
        userId: user.userId
      },
      include: {
        organizations: true
      }
    });

    const hasAccess = userOrganization?.organizations.some(
      (org) => org.organizationId === reimbursementRequest.organizationId
    );

    if (!hasAccess) {
      throw new InvalidOrganizationException('Reimbursement Request');
    }

    // If the reimbursement request has already been submitted to SABO, just return (message will be deleted by route)
    if (
      reimbursementRequest.reimbursementStatuses.some((status) => status.type === ReimbursementStatusType.SABO_SUBMITTED)
    ) {
      return;
    }

    // Call the service function to mark as SABO submitted
    await ReimbursementRequestService.markReimbursementRequestAsSaboSubmitted(
      reimbursementRequestId,
      user,
      reimbursementRequest.organization
    );
  }

  /**
   * Approves a change request from a Slack interactive button click.
   * Auth (admin/head/requested-reviewer) is enforced inside reviewChangeRequest.
   *
   * @param userSlackId Slack id of the user who clicked the button
   * @param crId the change request to approve
   * @param respond Bolt response callback bound to this interaction's response_url
   */
  static async handleApproveCRAction(
    userSlackId: string,
    crId: string,
    respond: (msg: {
      response_type?: 'ephemeral';
      text?: string;
      replace_original?: boolean;
      delete_original?: boolean;
    }) => Promise<unknown>
  ): Promise<void> {
    const cr = await prisma.change_Request.findUnique({
      where: {
        crId
      }
    });

    if (!cr) {
      throw new NotFoundException('Change Request', crId);
    }

    const reviewer = await prisma.user.findFirst({
      where: {
        userSettings: {
          slackId: userSlackId
        }
      },
      ...getUserQueryArgs(cr.organizationId)
    });

    if (!reviewer) {
      console.error('User not found for slack ID:', userSlackId);
      throw new NotFoundException('User', userSlackId);
    }

    const org = await prisma.organization.findUnique({
      where: {
        organizationId: cr.organizationId
      }
    });

    if (!org) {
      throw new NotFoundException('Organization', cr.organizationId);
    }

    const reviewerShared: User = userTransformer(reviewer);

    try {
      await ChangeRequestsService.reviewChangeRequest(reviewerShared, crId, true, org);
      await respond({
        replace_original: true,
        text: `✅ CR #${cr.identifier} approved by ${reviewer.firstName} ${reviewer.lastName}.`
      });
    } catch (error) {
      if (error instanceof AccessDeniedException) {
        await respond({
          response_type: 'ephemeral',
          text: `❌ You're not authorized to approve this CR. Only admins, team heads, or requested reviewers can approve.`
        });
      } else if (error instanceof NotFoundException) {
        await respond({
          response_type: 'ephemeral',
          text: `❌ ${error.message}`
        });
      } else if (error instanceof HttpException) {
        await respond({
          response_type: 'ephemeral',
          text: `❌ ${error.message}`
        });
      } else {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        console.error('Error approving CR via Slack:', error);
        await respond({
          response_type: 'ephemeral',
          text: `❌ An unexpected error occurred while approving this CR.\n\n*Error:* ${msg}`
        });
      }
    }
  }

  /**
   * Approves a team join request from a Slack interactive button click.
   * Auth (admin/head/lead) is enforced inside reviewTeamJoinRequest. Unlike handleApproveCRAction,
   * this catches lookup failures too (not just the review call itself) since there's no message
   * thread to fall back on for error reporting -- respond() is the only channel available.
   *
   * @param userSlackId Slack id of the user who clicked the button
   * @param teamJoinRequestId the team join request to approve
   * @param respond Bolt response callback bound to this interaction's response_url
   */
  static async handleApproveTeamJoinRequestAction(
    userSlackId: string,
    teamJoinRequestId: string,
    respond: (msg: {
      response_type?: 'ephemeral';
      text?: string;
      replace_original?: boolean;
      delete_original?: boolean;
    }) => Promise<unknown>
  ): Promise<void> {
    try {
      const teamJoinRequest = await prisma.team_Join_Request.findUnique({
        where: { teamJoinRequestId },
        include: { team: true }
      });
      if (!teamJoinRequest) {
        throw new NotFoundException('Team Join Request', teamJoinRequestId);
      }

      const reviewer = await prisma.user.findFirst({
        where: {
          userSettings: {
            slackId: userSlackId
          },
          roles: { some: { organizationId: teamJoinRequest.team.organizationId } }
        },
        ...getUserQueryArgs(teamJoinRequest.team.organizationId)
      });

      if (!reviewer) {
        console.error('User not found for slack ID:', userSlackId);
        throw new NotFoundException('User', userSlackId);
      }

      const org = await prisma.organization.findUnique({
        where: { organizationId: teamJoinRequest.team.organizationId }
      });

      if (!org) {
        throw new NotFoundException('Organization', teamJoinRequest.team.organizationId);
      }

      const reviewerShared: User = userTransformer(reviewer);
      const approved = await TeamsService.reviewTeamJoinRequest(reviewerShared, teamJoinRequestId, true, undefined, org);

      await respond({
        replace_original: true,
        text: `✅ ${approved.user.firstName} ${approved.user.lastName}'s request to join ${teamJoinRequest.team.teamName} was approved by ${reviewer.firstName} ${reviewer.lastName}.`
      });
    } catch (error) {
      if (error instanceof AccessDeniedException) {
        await respond({
          response_type: 'ephemeral',
          text: `❌ You're not authorized to approve this request. Only admins or the team head can approve.`
        });
      } else if (error instanceof NotFoundException || error instanceof HttpException) {
        await respond({
          response_type: 'ephemeral',
          text: `❌ ${error.message}`
        });
      } else {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        console.error('Error approving team join request via Slack:', error);
        await respond({
          response_type: 'ephemeral',
          text: `❌ An unexpected error occurred while approving this request.\n\n*Error:* ${msg}`
        });
      }
    }
  }

  /**
   * Given a slack event representing a message in a channel,
   * make the appropriate announcement change in prisma.
   * @param event the slack event that will be processed
   * @param organizationId the id of the organization represented by the slack api
   */
  static async processMessageSent(event: SlackMessageEvent, organizationId: string): Promise<void> {
    //get the name of the channel from the slack api
    const slackChannelName: string = (await getChannelName(event.channel)) ?? `Unknown_Channel:${event.channel}`;
    const dateCreated = new Date(1000 * Number(event.event_ts));

    //get the message that will be processed either as the event or within a subtype
    let eventMessage: SlackMessage;

    if (event.subtype) {
      switch (event.subtype) {
        case 'message_deleted':
          //delete the message using the client_msg_id
          eventMessage = (event as SlackDeletedMessage).previous_message;
          // bot and API posted messages have no client_msg_id, so they were never stored as announcements
          if (!eventMessage.client_msg_id) return;
          await AnnouncementService.deleteAnnouncement(eventMessage.client_msg_id, organizationId);
          return;
        case 'message_changed':
          eventMessage = (event as SlackUpdatedMessage).message;
          break;
        default:
          //other events that do not effect announcements
          return;
      }
    } else {
      eventMessage = event as SlackMessage;
    }

    //loop through the blocks of the meta data while accumulating the
    //text and users notified
    let messageText = '';
    let userIdsToNotify: string[] = [];

    //get the name of the user that sent the message from slack
    let userName = (await getUserName(eventMessage.user)) ?? '';

    //if slack could not produce the name of the user, look for their name in prisma
    if (!userName) {
      try {
        const userWithThatSlackId = await prisma.user.findFirst({ where: { userSettings: { slackId: eventMessage.user } } });
        userName = `${userWithThatSlackId?.firstName} ${userWithThatSlackId?.lastName}`;
      } catch {
        userName = 'Unknown_User:' + eventMessage.user;
      }
    }

    //pull out the blocks of data from the metadata within the message event
    const richTextBlocks = eventMessage.blocks?.filter((eventBlock: any) => eventBlock.type === 'rich_text');

    if (richTextBlocks && richTextBlocks.length > 0 && richTextBlocks[0].elements.length > 0) {
      for (const element of richTextBlocks[0].elements[0].elements) {
        messageText += await blockToString(element);
        userIdsToNotify = userIdsToNotify.concat(await blockToMentionedUsers(element, organizationId, event.channel));
      }
    } else {
      return;
    }

    //get rid of duplicates within the users to notify
    userIdsToNotify = [...new Set(userIdsToNotify)];

    //@channel, @here and direct mentions resolve slack ids across every org, so keep only members of this org;
    //nobody outside it could ever see the announcement
    const orgMembers = await prisma.user.findMany({
      where: { userId: { in: userIdsToNotify }, organizations: { some: { organizationId } } },
      select: { userId: true }
    });
    const orgMemberIds = new Set(orgMembers.map((user) => user.userId));
    userIdsToNotify = userIdsToNotify.filter((userId) => orgMemberIds.has(userId));

    //if no users are notified, disregard the message
    if (userIdsToNotify.length === 0) {
      return;
    }

    if (event.subtype === 'message_changed') {
      //try to edit the announcement, if no announcement with that id exists create a new announcement
      try {
        await AnnouncementService.updateAnnouncement(
          messageText,
          userIdsToNotify,
          userName,
          eventMessage.client_msg_id,
          slackChannelName,
          organizationId
        );
        return;
      } catch (error) {
        // only a missing announcement falls through to creating one below; a missing user still fails
        const announcementIsMissing =
          error instanceof NotFoundException &&
          !(await prisma.announcement.findUnique({
            where: { slackEventId: eventMessage.client_msg_id },
            select: { announcementId: true }
          }));
        if (!announcementIsMissing) throw error;
      }
    }

    await AnnouncementService.createAnnouncement(
      messageText,
      userIdsToNotify,
      dateCreated,
      userName,
      eventMessage.client_msg_id,
      slackChannelName,
      organizationId
    );
  }

  /**
   * Sends a plain text message from the bot to a slack channel on behalf of an admin.
   * Slack's control characters are escaped so the message is posted as written, meaning it
   * cannot ping @channel/@here, mention users, or embed formatted links.
   *
   * @param userId the id of the user sending the message
   * @param organization the organization the user is sending the message from
   * @param channelId the id of the slack channel to send the message to
   * @param message the text of the message
   * @returns the id and name of the channel and the timestamp of the sent message
   * @throws if the user is not an admin, the organization is not linked to the bot's workspace, or the channel is missing, archived, or does not contain the bot
   */
  static async sendMessageToChannel(
    userId: string,
    organization: Organization,
    channelId: string,
    message: string
  ): Promise<{ channelId: string; channelName: string; ts: string }> {
    if (!(await userHasPermission(userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('send slack messages');
    }

    // the bot lives in a single workspace, so only the organization linked to it may post there
    if (!organization.slackWorkspaceId || organization.slackWorkspaceId !== (await getWorkspaceId())) {
      throw new AccessDeniedException("this organization is not linked to the bot's slack workspace");
    }

    const channel = await getChannelInfo(channelId);
    if (!channel) throw new NotFoundException('Slack Channel', channelId);
    if (channel.isArchived) throw new HttpException(400, `Slack channel #${channel.name} is archived`);
    if (!channel.isMember) {
      throw new HttpException(
        400,
        `The FinishLine bot is not a member of #${channel.name}, add it to the channel before sending messages there`
      );
    }

    const escapedMessage = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const { ts } = await postMessageToChannel(channelId, escapedMessage);

    return { channelId, channelName: channel.name, ts };
  }

  /**
   * Posts a message to the bay dashboard when someone tags the bot with the bay dashboard keyword, from any channel
   * the bot is in, e.g. "@FinishLine /bay-dashboard Pizza in the bay at 6!".
   * The sender must have linked this Slack account to a FinishLine member of an organization in this workspace.
   * Mentions without the keyword are ignored, since people tag the bot for other reasons too.
   *
   * @param event the app_mention event Slack sent
   * @param slackWorkspaceId the id of the Slack workspace the message was sent in
   * @param botUserId the Slack user id of the bot, whose mention is left out of the message
   * @returns the slug of the organization whose bay dashboard changed, or undefined if nothing was posted
   */
  static async handleBayDashboardMention(
    event: SlackAppMentionEvent,
    slackWorkspaceId: string,
    botUserId?: string
  ): Promise<string | undefined> {
    const { user: slackUserId } = event;
    if (!slackUserId || event.bot_id) return undefined;
    const replyTo = { ...event, user: slackUserId };

    const mention = await readBayDashboardMention(event, botUserId);
    if (mention.status === 'not-for-dashboard') return undefined;
    if (mention.status === 'invalid') {
      await replyToBayDashboardMention(replyTo, mention.reply);
      return undefined;
    }
    const { message } = mention;

    const user = await prisma.user.findFirst({
      where: {
        userSettings: { slackId: slackUserId },
        organizations: { some: { slackWorkspaceId, dateDeleted: null } }
      },
      select: {
        userId: true,
        organizations: {
          where: { slackWorkspaceId, dateDeleted: null },
          select: { organizationId: true, slug: true },
          orderBy: { dateCreated: 'asc' },
          take: 1
        }
      }
    });

    const [organization] = user?.organizations ?? [];
    if (!user || !organization) {
      await replyToBayDashboardMention(
        replyTo,
        `Your Slack account isn't linked to a FinishLine member, so your message wasn't posted to the bay dashboard. Add your Slack ID in <${getFrontendBaseUrl()}/settings|your FinishLine settings> and try again.`
      );
      return undefined;
    }

    await BayDashboardService.createBayDashboardSlackMention(
      organization.organizationId,
      user.userId,
      message,
      event.channel,
      event.ts
    );

    await reactToMessage(event.channel, event.ts, 'white_check_mark');

    return organization.slug;
  }

  /**
   * Keeps the bay dashboard in step when a Slack message that posted to it is edited or deleted.
   * Deleting the message, or editing out the bay dashboard keyword, removes it so the TV goes back to the previous one.
   * An edit that breaks the posting rules, like making the message too long, keeps the old message and tells the sender.
   * Edits and deletes of every other message are ignored.
   *
   * @param event the message_changed or message_deleted event Slack sent; other message events are ignored
   * @param botUserId the Slack user id of the bot, whose mention is left out of the message
   * @returns the slug of the organization whose bay dashboard changed, or undefined if nothing changed
   */
  static async handleBayDashboardMentionChange(event: SlackMessageEvent, botUserId?: string): Promise<string | undefined> {
    if (event.subtype === 'message_deleted') {
      const { previous_message: deleted } = event as SlackDeletedMessage;
      const mention =
        deleted?.ts && (await BayDashboardService.getActiveBayDashboardSlackMention(event.channel, deleted.ts));
      if (!mention) return undefined;

      await BayDashboardService.deleteBayDashboardSlackMention(event.channel, deleted.ts);
      return mention.slug;
    }

    if (event.subtype !== 'message_changed') return undefined;

    const { message: edited } = event as SlackUpdatedMessage;
    const mention = edited?.ts && (await BayDashboardService.getActiveBayDashboardSlackMention(event.channel, edited.ts));
    if (!mention) return undefined;

    const read = await readBayDashboardMention(edited, botUserId);

    if (read.status === 'not-for-dashboard') {
      await BayDashboardService.deleteBayDashboardSlackMention(event.channel, edited.ts);
      return mention.slug;
    }

    if (read.status === 'invalid') {
      if (edited.user) {
        await replyToBayDashboardMention(
          { channel: event.channel, thread_ts: edited.thread_ts, user: edited.user },
          `${read.reply} The bay dashboard is still showing your original message.`
        );
      }
      return undefined;
    }

    // slack also sends edits for link previews and reactions, which don't change the text
    if (read.message === mention.message) return undefined;

    await BayDashboardService.editBayDashboardSlackMention(event.channel, edited.ts, read.message);
    return mention.slug;
  }
}
