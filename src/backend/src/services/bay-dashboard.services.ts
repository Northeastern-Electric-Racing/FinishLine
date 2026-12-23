import { Event_Status, Organization, WBS_Element_Status } from '@prisma/client';
import dayjs from 'dayjs';
import { LRUCache } from 'lru-cache';
import {
  BAY_DASHBOARD_CALENDAR_DAYS_AHEAD,
  BayDashboardCountdown,
  PublicBayDashboardAppreciation,
  PublicBayDashboardCalendarEvent,
  PublicBayDashboardConfig,
  PublicBayDashboardOverdueWorkPackage,
  PublicBayDashboardSlackMention,
  PublicBayDashboardTierListEntry,
  RotationSecondsBySize
} from 'shared';
import prisma from '../prisma/prisma.js';
import {
  getBayDashboardCalendarEventQueryArgs,
  getBayDashboardCountdownQueryArgs,
  getBayDashboardOverdueWorkPackageQueryArgs,
  getBayDashboardTierListTeamQueryArgs,
  getPublicBayDashboardConfigQueryArgs,
  getPublicBayDashboardSlackMentionQueryArgs
} from '../prisma-query-args/bay-dashboard.query-args.js';
import {
  bayDashboardCountdownTransformer,
  bayDashboardWidgetSizeTransformer,
  publicBayDashboardCalendarEventsTransformer,
  publicBayDashboardConfigTransformer,
  publicBayDashboardOverdueWorkPackageTransformer,
  publicBayDashboardSlackMentionTransformer,
  publicBayDashboardTierListEntryTransformer
} from '../transformers/bay-dashboard.transformer.js';
import { DeletedException, NotFoundException } from '../utils/errors.utils.js';
import { visibleEventTypeWhere } from '../utils/calendar.utils.js';
import {
  getChannelInfo,
  getRecentChannelMessages,
  getUserImageUrl,
  SlackChannelHistoryMessage
} from '../integrations/slack.js';
import { slackMarkupToString, slackRichTextToString } from '../utils/slack.utils.js';

/**
 * Gets how long each widget size rotates for an organization.
 * Sizes that the organization hasn't yet configured fall back to the default.
 * @param organizationId the organization the rotations belong to
 * @returns the rotation seconds keyed by widget size
 */
export const getRotationSecondsBySize = async (organizationId: string): Promise<RotationSecondsBySize> => {
  const rotations = await prisma.bay_Dashboard_Rotation.findMany({
    where: { organizationId, dateDeleted: null },
    select: { size: true, rotationSeconds: true }
  });

  return Object.fromEntries(
    rotations.map((rotation) => [bayDashboardWidgetSizeTransformer(rotation.size), rotation.rotationSeconds])
  );
};

// message subtypes that are still a person posting in the channel; joins, bot posts, edits and the like are not
const APPRECIATION_MESSAGE_SUBTYPES = new Set(['thread_broadcast', 'file_share']);

/**
 * Turns a message in an appreciations channel into what the TV shows, if it's one a FinishLine member posted to the channel.
 * Thread replies don't count unless they were also sent to the channel, and messages with no text, like a lone image, are skipped.
 * Messages from Slack users who haven't linked their Slack account to a member of the organization are skipped too,
 * the same as the @bay-dashboard widget, so everything on the public TV comes from a known member.
 * @param message the Slack message, from the channel's history or a message event
 * @param organizationId the organization the channel belongs to, whose members' messages count
 * @returns the appreciation to show, or undefined if the message isn't one
 */
export const slackMessageToAppreciation = async (
  message: SlackChannelHistoryMessage,
  organizationId: string
): Promise<PublicBayDashboardAppreciation | undefined> => {
  const { user: slackUserId } = message;
  if (!slackUserId || message.bot_id) return undefined;
  if (message.subtype !== undefined && !APPRECIATION_MESSAGE_SUBTYPES.has(message.subtype)) return undefined;
  const isThreadReply = message.thread_ts !== undefined && message.thread_ts !== message.ts;
  if (isThreadReply && message.subtype !== 'thread_broadcast') return undefined;

  // checked before reading the text, which can look up mentioned users' names in Slack
  const member = await prisma.user.findFirst({
    where: { userSettings: { slackId: slackUserId }, organizations: { some: { organizationId } } },
    select: { firstName: true, lastName: true }
  });
  if (!member) return undefined;

  // some clients send blocks that aren't rich_text, which have no text of their own, so fall back to the raw text
  const richText = message.blocks?.length ? await slackRichTextToString(message.blocks) : '';
  const text = richText.trim() ? richText : slackMarkupToString(message.text ?? '');
  const messageText = text.replace(/\s+/g, ' ').trim();
  if (!messageText) return undefined;

  return { message: messageText, senderName: `${member.firstName} ${member.lastName}` };
};

// the channel's history is read a page at a time, past joins, bot posts and non-members' messages, until an appreciation
// is found; the page cap bounds how much of a busy channel one read can go through, since Slack rate limits history reads
const APPRECIATION_HISTORY_PAGE_SIZE = 100;
const APPRECIATION_HISTORY_MAX_PAGES = 3;

// the cached appreciation, with the Slack timestamp of its message so an older message never replaces a newer one
type CachedAppreciation = { appreciation: PublicBayDashboardAppreciation | null; ts?: string };

/**
 * Whether one Slack message timestamp is later than another.
 * Slack timestamps are fixed-width epoch seconds with microseconds, so they compare correctly as strings.
 */
const isLaterSlackTs = (ts: string, than?: string) => than === undefined || ts > than;

/**
 * Whether two appreciations would look the same on the TV.
 */
const sameAppreciation = (a?: PublicBayDashboardAppreciation | null, b?: PublicBayDashboardAppreciation | null) =>
  a?.message === b?.message && a?.senderName === b?.senderName;

/**
 * Gets the newest appreciation from Slack by reading the channel's history, newest first.
 * @param channelId the appreciations channel
 * @param organizationId the organization the channel belongs to
 * @returns the newest appreciation and its message's timestamp, or a null appreciation if the history read has none
 *   or the channel is no longer public
 */
const fetchLatestAppreciation = async (channelId: string, organizationId: string): Promise<CachedAppreciation> => {
  // the channel was public when an admin set it, but it can be made private or deleted since, and the TV is public
  const channel = await getChannelInfo(channelId);
  if (!channel || channel.isPrivate) return { appreciation: null };

  let cursor: string | undefined;
  for (let page = 0; page < APPRECIATION_HISTORY_MAX_PAGES; page++) {
    const { messages, nextCursor } = await getRecentChannelMessages(channelId, APPRECIATION_HISTORY_PAGE_SIZE, cursor);
    for (const message of messages) {
      const appreciation = await slackMessageToAppreciation(message, organizationId);
      if (appreciation) return { appreciation, ts: message.ts };
    }
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  return { appreciation: null };
};

type AppreciationCacheContext = { channelId: string; organizationId: string };

/**
 * The newest appreciation per organization and channel, so the TVs and Admin Tools previews don't each read
 * Slack's history, which Slack rate limits. New messages update it as they arrive and edits or deletes read the
 * history again; the time limit only catches events that were missed, like ones sent while the backend was down.
 * If Slack can't be read once the time is up, the last appreciation keeps showing.
 */
const appreciationCache = new LRUCache<string, CachedAppreciation, AppreciationCacheContext>({
  max: 100,
  ttl: 1000 * 60 * 15,
  allowStaleOnFetchRejection: true,
  fetchMethod: (_key, _staleValue, { context }) => fetchLatestAppreciation(context.channelId, context.organizationId)
});

const appreciationCacheKey = ({ organizationId, channelId }: AppreciationCacheContext) => `${organizationId}:${channelId}`;

/**
 * Counts, per cache key, the edits and deletes that started a history read and the new messages that were cached,
 * so events handled at the same time can tell when another one has made their result out of date.
 * Each event's work involves waiting on Slack or the database, so they finish in no particular order.
 */
const appreciationEventCounts = new Map<string, { refreshes: number; newMessages: number }>();

const getAppreciationEventCounts = (key: string) => {
  let counts = appreciationEventCounts.get(key);
  if (!counts) {
    counts = { refreshes: 0, newMessages: 0 };
    appreciationEventCounts.set(key, counts);
  }
  return counts;
};

export default class BayDashboardService {
  /**
   * Finds the organization a public bay dashboard URL refers to.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the id of the organization with that slug
   */
  static async getOrganizationBySlug(slug: string): Promise<Pick<Organization, 'organizationId' | 'dateDeleted'>> {
    const organization = await prisma.organization.findUnique({
      where: { slug },
      select: { organizationId: true, dateDeleted: true }
    });

    if (!organization) throw new NotFoundException('Organization', slug);
    if (organization.dateDeleted) throw new DeletedException('Organization', slug);

    return organization;
  }

  /**
   * Gets the config the TV in the bay should be displaying.
   * Public, so the TV can load it without logging in.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the slots to render, or null if the organization has never saved a config
   */
  static async getBayDashboardConfig(slug: string): Promise<PublicBayDashboardConfig | null> {
    const organization = await BayDashboardService.getOrganizationBySlug(slug);

    const config = await prisma.bay_Dashboard_Config.findFirst({
      where: { organizationId: organization.organizationId, dateDeleted: null },
      orderBy: { dateCreated: 'desc' },
      ...getPublicBayDashboardConfigQueryArgs()
    });

    if (!config) return null;

    const rotations = await getRotationSecondsBySize(organization.organizationId);
    return publicBayDashboardConfigTransformer(config, rotations);
  }

  /**
   * Gets the organization's bay dashboard countdowns.
   * Public, so the TV's countdown widgets can load them without logging in.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the organization's non-deleted countdowns
   */
  static async getBayDashboardCountdowns(slug: string): Promise<BayDashboardCountdown[]> {
    const organization = await BayDashboardService.getOrganizationBySlug(slug);

    const countdowns = await prisma.bay_Dashboard_Countdown.findMany({
      where: { organizationId: organization.organizationId, dateDeleted: null },
      ...getBayDashboardCountdownQueryArgs()
    });

    return countdowns.map(bayDashboardCountdownTransformer);
  }

  /**
   * Gets the scheduled events the TV's calendar widget shows.
   * A multi-day event comes back once, with the full range of its schedule slot, and the TV splits it across its days.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the organization's scheduled events happening from a day ago to a few days ahead, ordered by start time
   */
  static async getBayDashboardCalendarEvents(slug: string): Promise<PublicBayDashboardCalendarEvent[]> {
    const organization = await BayDashboardService.getOrganizationBySlug(slug);

    const windowStart = dayjs().subtract(1, 'day').toDate();
    const windowEnd = dayjs()
      .add(BAY_DASHBOARD_CALENDAR_DAYS_AHEAD + 2, 'day')
      .toDate();

    const overlapsWindow = { startTime: { lte: windowEnd }, endTime: { gte: windowStart } };

    const events = await prisma.event.findMany({
      where: {
        dateDeleted: null,
        status: Event_Status.SCHEDULED,
        // the TV is public, so it never shows lead calendar events
        eventType: {
          ...(await visibleEventTypeWhere(null, organization.organizationId)),
          calendars: { some: { dateDeleted: null } }
        },
        scheduledTimes: { some: overlapsWindow }
      },
      ...getBayDashboardCalendarEventQueryArgs(overlapsWindow)
    });

    return events
      .flatMap(publicBayDashboardCalendarEventsTransformer)
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  }

  /**
   * Gets the overdue work packages the TV's overdue widget shows.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the organization's incomplete, non-deleted work packages whose end date has passed, most overdue first
   */
  static async getBayDashboardOverdueWorkPackages(slug: string): Promise<PublicBayDashboardOverdueWorkPackage[]> {
    const organization = await BayDashboardService.getOrganizationBySlug(slug);
    const now = new Date();

    const workPackages = await prisma.work_Package.findMany({
      where: {
        startDate: { lt: now },
        wbsElement: {
          organizationId: organization.organizationId,
          dateDeleted: null,
          status: { not: WBS_Element_Status.COMPLETE }
        }
      },
      ...getBayDashboardOverdueWorkPackageQueryArgs()
    });

    return workPackages
      .map((wp) => publicBayDashboardOverdueWorkPackageTransformer(wp, now))
      .filter(({ endDate }) => endDate < now)
      .sort((a, b) => a.endDate.getTime() - b.endDate.getTime());
  }

  /**
   * Gets the newest message posted from Slack, which the TV's @bay-dashboard widget shows.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the newest message with its sender's name, or null if nobody has posted one
   */
  static async getBayDashboardSlackMention(slug: string): Promise<PublicBayDashboardSlackMention | null> {
    const organization = await BayDashboardService.getOrganizationBySlug(slug);

    const mention = await prisma.bay_Dashboard_Slack_Mention.findFirst({
      where: { organizationId: organization.organizationId },
      orderBy: { createdAt: 'desc' },
      ...getPublicBayDashboardSlackMentionQueryArgs()
    });

    return mention && publicBayDashboardSlackMentionTransformer(mention);
  }

  /**
   * Saves a message someone posted to the bay dashboard from Slack, replacing the one the TV shows.
   * @param organizationId the organization whose bay dashboard the message is for
   * @param userId the FinishLine user who sent the message, already checked to be in the organization
   * @param message the message to show
   * @returns the saved message with its sender's name
   */
  static async createBayDashboardSlackMention(
    organizationId: string,
    userId: string,
    message: string
  ): Promise<PublicBayDashboardSlackMention> {
    const mention = await prisma.bay_Dashboard_Slack_Mention.create({
      data: { message, userCreatedId: userId, organizationId },
      ...getPublicBayDashboardSlackMentionQueryArgs()
    });

    return publicBayDashboardSlackMentionTransformer(mention);
  }

  /**
   * Gets the newest message in the organization's appreciations Slack channel, which the TV's appreciations widget shows.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns the newest appreciation with its sender's name,
   *   or null if the organization has no appreciations channel or nobody has posted in it recently
   */
  static async getBayDashboardAppreciation(slug: string): Promise<PublicBayDashboardAppreciation | null> {
    const { organizationId } = await BayDashboardService.getOrganizationBySlug(slug);
    const { appreciationsSlackChannelId: channelId } = await prisma.organization.findUniqueOrThrow({
      where: { organizationId },
      select: { appreciationsSlackChannelId: true }
    });
    if (!channelId) return null;

    const context = { channelId, organizationId };
    const key = appreciationCacheKey(context);
    // a message event can replace the appreciation while Slack is being read, and the replaced read then gives
    // back nothing, so the cache is checked again for what replaced it
    const cached = (await appreciationCache.fetch(key, { context })) ?? appreciationCache.peek(key, { allowStale: true });
    return cached?.appreciation ?? null;
  }

  /**
   * Keeps the appreciations widget up to date as messages are posted, edited or deleted in an appreciations channel.
   * A new message becomes the appreciation right away, unless a later one already has. An edit or delete might change
   * which message is newest, so the channel is read again; if Slack can't be read, the current appreciation stays.
   * @param message the message from the event, or for an edit or delete the subtype alone is enough
   * @param channelId the channel the event happened in, already known to be the organization's appreciations channel
   * @param organizationId the organization the channel belongs to
   * @returns whether what the TV shows changed
   */
  static async handleAppreciationsMessageEvent(
    message: SlackChannelHistoryMessage,
    channelId: string,
    organizationId: string
  ): Promise<boolean> {
    const context = { channelId, organizationId };
    const key = appreciationCacheKey(context);
    const current = () => appreciationCache.peek(key, { allowStale: true });

    const counts = getAppreciationEventCounts(key);

    if (message.subtype === 'message_changed' || message.subtype === 'message_deleted') {
      // read Slack directly rather than through the cache, which would join a read already underway that started
      // before this edit or delete and so may not reflect it
      counts.refreshes += 1;
      const refresh = counts.refreshes;
      const newMessagesBefore = counts.newMessages;

      let latest: CachedAppreciation;
      try {
        latest = await fetchLatestAppreciation(channelId, organizationId);
      } catch (error: unknown) {
        // the current appreciation keeps showing if Slack can't be read
        console.error('Failed to read the appreciations channel after a message was edited or deleted:', error);
        return false;
      }

      if (counts.refreshes !== refresh) return false;

      // if a new msg came in while we were fetching channel history, only use what we fetched if it includes that msg
      const before = current();
      const readReachedCached =
        latest.ts !== undefined && (before?.ts === undefined || !isLaterSlackTs(before.ts, latest.ts));
      if (counts.newMessages !== newMessagesBefore && !readReachedCached) return false;

      appreciationCache.set(key, latest);
      // slack also sends edits for link previews and thread replies, which don't change what the TV shows
      return !sameAppreciation(before?.appreciation, latest.appreciation);
    }

    const refreshesBefore = counts.refreshes;
    const appreciation = await slackMessageToAppreciation(message, organizationId);
    if (!appreciation || !message.ts) return false;

    // an edit or delete while the sender was looked up reads the channel again, which includes this message if it
    // still exists, so caching it now could bring back a message that was deleted in the meantime
    if (counts.refreshes !== refreshesBefore) return false;

    // looking up the sender's name takes time, so a later message's event may have finished first
    if (!isLaterSlackTs(message.ts, current()?.ts)) return false;

    counts.newMessages += 1;
    appreciationCache.set(key, { appreciation, ts: message.ts });
    return true;
  }

  /**
   * Gets the tier list the TV's tier list widget shows, ranking each active team's head by how many overdue work
   * packages their team has across all of its projects. Each head's Slack photo url is included.
   * @param slug the organization slug from the /bay-dashboard/:slug URL
   * @returns one entry per non-archived team, fewest overdue work packages (best tier) first, ties by team name
   */
  static async getBayDashboardTierList(slug: string): Promise<PublicBayDashboardTierListEntry[]> {
    const organization = await BayDashboardService.getOrganizationBySlug(slug);
    const now = new Date();

    const teams = await prisma.team.findMany({
      where: { organizationId: organization.organizationId, dateArchived: null },
      ...getBayDashboardTierListTeamQueryArgs(organization.organizationId, now)
    });

    // photo urls are cached per slack id, so this only reaches Slack for heads it hasn't seen in the last day
    const entries = await Promise.all(
      teams.map(async (team) => {
        const slackId = team.head.userSettings?.slackId;
        const photoUrl = slackId ? await getUserImageUrl(slackId) : undefined;
        return publicBayDashboardTierListEntryTransformer(team, now, photoUrl);
      })
    );

    return entries.sort((a, b) => a.overdueCount - b.overdueCount || a.teamName.localeCompare(b.teamName));
  }
}
