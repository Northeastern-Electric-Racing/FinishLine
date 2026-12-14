import { Organization, User } from '@prisma/client';
import { Mock, vi } from 'vitest';
import BayDashboardService from '../../src/services/bay-dashboard.services.js';
import OrganizationsService from '../../src/services/organizations.services.js';
import SlackController from '../../src/controllers/slack.controllers.js';
import { SlackMessageEvent } from '../../src/services/slack.services.js';
import {
  AccessDeniedAdminOnlyException,
  DeletedException,
  HttpException,
  NotFoundException
} from '../../src/utils/errors.utils.js';
import { batmanAppAdmin, member, robinMember } from '../test-data/users.test-data.js';
import { createTestOrganization, createTestUser, resetUsers } from '../test-utils.js';
import prisma from '../../src/prisma/prisma.js';
import {
  getChannelInfo,
  getChannelName,
  getRecentChannelMessages,
  SlackChannelHistoryMessage
} from '../../src/integrations/slack.js';
import { broadcastBayDashboardUpdate } from '../../src/utils/bay-dashboard-events.utils.js';

vi.mock('../../src/integrations/slack.js', () => ({
  getChannelInfo: vi.fn(),
  getChannelName: vi.fn(),
  getRecentChannelMessages: vi.fn(),
  getWorkspaceId: vi.fn()
}));

vi.mock('../../src/utils/bay-dashboard-events.utils.js', () => ({
  broadcastBayDashboardUpdate: vi.fn()
}));

const SENDER_SLACK_ID = 'U0SENDER';

// the latest appreciation is cached per channel for the life of the process, so each test reads its own channel
let channelCount = 0;
const nextChannelId = () => `C0APPRECIATE${(channelCount += 1)}`;

const slackMessage = (text: string, overrides: Partial<SlackChannelHistoryMessage> = {}): SlackChannelHistoryMessage => ({
  type: 'message',
  user: SENDER_SLACK_ID,
  text,
  ts: '1765400000.000100',
  blocks: [{ type: 'rich_text', elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text }] }] }],
  ...overrides
});

describe('Bay Dashboard Appreciations', () => {
  let organization: Organization;
  let admin: User;
  let sender: User;
  let channelId: string;

  const setChannel = (id: string | null) =>
    prisma.organization.update({
      where: { organizationId: organization.organizationId },
      data: { appreciationsSlackChannelId: id }
    });

  const getAppreciation = () => BayDashboardService.getBayDashboardAppreciation(organization.slug);

  beforeEach(async () => {
    vi.clearAllMocks();
    organization = await createTestOrganization();
    admin = await createTestUser(batmanAppAdmin, organization.organizationId);
    channelId = nextChannelId();
    organization = await setChannel(channelId);
    // the sender is a member of the organization with their Slack account linked, so their messages count
    sender = await createTestUser(member, organization.organizationId);
    await prisma.user_Settings.create({ data: { userId: sender.userId, slackId: SENDER_SLACK_ID } });
    (getChannelInfo as Mock).mockResolvedValue({
      name: 'appreciations',
      isArchived: false,
      isMember: true,
      isPrivate: false
    });
    (getChannelName as Mock).mockResolvedValue('general');
    (getRecentChannelMessages as Mock).mockResolvedValue([]);
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('Get Bay Dashboard Appreciation', () => {
    it('returns null without reading Slack when the organization has no appreciations channel', async () => {
      await setChannel(null);

      await expect(getAppreciation()).resolves.toBeNull();
      expect(getRecentChannelMessages).not.toHaveBeenCalled();
    });

    it('returns null when the channel has nothing a person posted', async () => {
      await expect(getAppreciation()).resolves.toBeNull();
    });

    it('returns the newest message a member posted, with their FinishLine name', async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([
        slackMessage('Bob joined', { subtype: 'channel_join' }),
        slackMessage('Deploy finished', { bot_id: 'B0BOT' }),
        slackMessage('Shoutout to the aero team!'),
        slackMessage('An older shoutout')
      ]);

      await expect(getAppreciation()).resolves.toEqual({
        message: 'Shoutout to the aero team!',
        senderName: `${member.firstName} ${member.lastName}`
      });
      expect(getRecentChannelMessages).toHaveBeenCalledWith(channelId, expect.any(Number));
    });

    it("skips messages from Slack users who aren't linked to a member of the organization", async () => {
      const otherOrganization = await prisma.organization.create({
        data: { name: 'Other Org', slug: 'other-org', userCreated: { connect: { userId: admin.userId } } }
      });
      const outsider = await createTestUser(robinMember, otherOrganization.organizationId);
      await prisma.user_Settings.create({ data: { userId: outsider.userId, slackId: 'U0OUTSIDER' } });
      (getRecentChannelMessages as Mock).mockResolvedValue([
        slackMessage('From someone with no FinishLine account', { user: 'U0STRANGER' }),
        slackMessage("From another organization's member", { user: 'U0OUTSIDER' }),
        slackMessage('Thanks for the help!')
      ]);

      await expect(getAppreciation()).resolves.toEqual({
        message: 'Thanks for the help!',
        senderName: `${member.firstName} ${member.lastName}`
      });
    });

    it('returns null without reading the history once the channel has been made private', async () => {
      (getChannelInfo as Mock).mockResolvedValue({
        name: 'appreciations',
        isArchived: false,
        isMember: true,
        isPrivate: true
      });
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Secret')]);

      await expect(getAppreciation()).resolves.toBeNull();
      expect(getRecentChannelMessages).not.toHaveBeenCalled();
    });

    it('returns null once the channel has been deleted', async () => {
      (getChannelInfo as Mock).mockResolvedValue(undefined);

      await expect(getAppreciation()).resolves.toBeNull();
      expect(getRecentChannelMessages).not.toHaveBeenCalled();
    });

    it("uses the raw text when a message's blocks aren't rich text", async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([
        slackMessage('From an integration', { blocks: [{ type: 'section' }] })
      ]);

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'From an integration' });
    });

    it('skips messages with no text and falls back to the raw text when there are no blocks', async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([
        slackMessage('', { subtype: 'file_share', blocks: [] }),
        slackMessage('Pizza &amp; wings for <!here>', { blocks: undefined })
      ]);

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'Pizza & wings for @here' });
    });

    it('reads Slack once and serves later requests from the cache', async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Cached')]);

      await getAppreciation();
      await getAppreciation();

      expect(getRecentChannelMessages).toHaveBeenCalledTimes(1);
    });

    it('fails for a slug that does not belong to an organization', async () => {
      await expect(BayDashboardService.getBayDashboardAppreciation('missing')).rejects.toThrow(
        new NotFoundException('Organization', 'missing')
      );
    });

    it('fails for a deleted organization', async () => {
      await prisma.organization.update({
        where: { organizationId: organization.organizationId },
        data: { dateDeleted: new Date() }
      });

      await expect(getAppreciation()).rejects.toThrow(new DeletedException('Organization', organization.slug));
    });
  });

  describe('live updates from Slack message events', () => {
    const messageEvent = (message: SlackChannelHistoryMessage, channel = channelId): SlackMessageEvent => ({
      ...message,
      type: 'message',
      channel,
      event_ts: message.ts ?? '1765400000.000100',
      channel_type: 'channel'
    });

    it('shows a new message right away without reading Slack, and updates the TV', async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Old', { ts: '1765400000.000100' })]);
      await getAppreciation();

      await SlackController.processAppreciationsMessageEvent(
        messageEvent(slackMessage('New shoutout!', { ts: '1765400001.000100' }))
      );

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'New shoutout!' });
      expect(getRecentChannelMessages).toHaveBeenCalledTimes(1);
      expect(broadcastBayDashboardUpdate).toHaveBeenCalledWith(organization.slug);
    });

    it("doesn't let an older message's event replace a newer one that finished first", async () => {
      await SlackController.processAppreciationsMessageEvent(
        messageEvent(slackMessage('Newer', { ts: '1765400002.000100' }))
      );
      await SlackController.processAppreciationsMessageEvent(
        messageEvent(slackMessage('Older', { ts: '1765400001.000100' }))
      );

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'Newer' });
      expect(broadcastBayDashboardUpdate).toHaveBeenCalledTimes(1);
    });

    it('ignores thread replies, joins and bot posts', async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Current')]);
      await getAppreciation();

      await SlackController.processAppreciationsMessageEvent(
        messageEvent(slackMessage('a reply', { thread_ts: '1.000001', ts: '2.000001' }))
      );
      await SlackController.processAppreciationsMessageEvent(
        messageEvent(slackMessage('Bob joined', { subtype: 'channel_join' }))
      );
      await SlackController.processAppreciationsMessageEvent(messageEvent(slackMessage('beep', { bot_id: 'B0BOT' })));

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'Current' });
      expect(broadcastBayDashboardUpdate).not.toHaveBeenCalled();
    });

    it('shows a thread reply that was also sent to the channel', async () => {
      await SlackController.processAppreciationsMessageEvent(
        messageEvent(slackMessage('also sent', { subtype: 'thread_broadcast', thread_ts: '1.000001', ts: '2.000001' }))
      );

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'also sent' });
    });

    it('reads Slack again after a message is edited or deleted', async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Before')]);
      await getAppreciation();

      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('After')]);
      await SlackController.processAppreciationsMessageEvent(messageEvent(slackMessage('', { subtype: 'message_deleted' })));

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'After' });
      expect(getRecentChannelMessages).toHaveBeenCalledTimes(2);
      expect(broadcastBayDashboardUpdate).toHaveBeenCalledWith(organization.slug);
    });

    it("doesn't update the TV when an edit doesn't change the newest appreciation", async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Same')]);
      await getAppreciation();

      await SlackController.processAppreciationsMessageEvent(messageEvent(slackMessage('', { subtype: 'message_changed' })));

      expect(broadcastBayDashboardUpdate).not.toHaveBeenCalled();
    });

    it("keeps showing the current appreciation when Slack can't be read after an edit", async () => {
      (getRecentChannelMessages as Mock).mockResolvedValue([slackMessage('Still here')]);
      await getAppreciation();

      (getRecentChannelMessages as Mock).mockRejectedValue(new Error('ratelimited'));
      await SlackController.processAppreciationsMessageEvent(messageEvent(slackMessage('', { subtype: 'message_changed' })));

      await expect(getAppreciation()).resolves.toMatchObject({ message: 'Still here' });
    });

    it('updates every organization that uses the channel', async () => {
      const other = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'other-org',
          appreciationsSlackChannelId: channelId,
          userCreated: { connect: { userId: admin.userId } },
          users: { connect: { userId: sender.userId } }
        }
      });

      await SlackController.processAppreciationsMessageEvent(messageEvent(slackMessage('For both')));

      expect(broadcastBayDashboardUpdate).toHaveBeenCalledWith(organization.slug);
      expect(broadcastBayDashboardUpdate).toHaveBeenCalledWith(other.slug);
    });

    it('ignores messages in a private channel', async () => {
      await SlackController.processAppreciationsMessageEvent({
        ...messageEvent(slackMessage('Secret')),
        channel_type: 'group'
      });

      expect(broadcastBayDashboardUpdate).not.toHaveBeenCalled();
    });

    it("ignores messages in channels that aren't an appreciations channel", async () => {
      await SlackController.processAppreciationsMessageEvent(messageEvent(slackMessage('elsewhere'), 'C0OTHER'));

      expect(broadcastBayDashboardUpdate).not.toHaveBeenCalled();
    });
  });

  describe('Set Appreciations Slack Channel Id', () => {
    it('saves a channel the bot is in', async () => {
      const newChannelId = nextChannelId();
      (getChannelInfo as Mock).mockResolvedValue({
        name: 'appreciations',
        isArchived: false,
        isMember: true,
        isPrivate: false
      });

      const updated = await OrganizationsService.setAppreciationsSlackChannelId(
        newChannelId,
        admin,
        organization.organizationId
      );

      expect(updated.appreciationsSlackChannelId).toBe(newChannelId);
    });

    it("refuses a channel the bot isn't in", async () => {
      (getChannelInfo as Mock).mockResolvedValue({
        name: 'appreciations',
        isArchived: false,
        isMember: false,
        isPrivate: false
      });

      await expect(
        OrganizationsService.setAppreciationsSlackChannelId(nextChannelId(), admin, organization.organizationId)
      ).rejects.toThrow(
        new HttpException(400, 'Add the FinishLine bot to #appreciations before using it as the appreciations channel')
      );
    });

    it('refuses a private channel, since the bay dashboard is public', async () => {
      (getChannelInfo as Mock).mockResolvedValue({ name: 'leadership', isArchived: false, isMember: true, isPrivate: true });

      await expect(
        OrganizationsService.setAppreciationsSlackChannelId(nextChannelId(), admin, organization.organizationId)
      ).rejects.toThrow(
        new HttpException(
          400,
          'Only a public Slack channel can be the appreciations channel, since the bay dashboard is public'
        )
      );
    });

    it("refuses a channel that doesn't exist", async () => {
      (getChannelInfo as Mock).mockResolvedValue(undefined);

      await expect(
        OrganizationsService.setAppreciationsSlackChannelId('C0MISSING', admin, organization.organizationId)
      ).rejects.toThrow(new HttpException(400, 'No Slack channel found with id C0MISSING'));
    });

    it('only lets admins set it', async () => {
      const notAdmin = await createTestUser(member, organization.organizationId);

      await expect(
        OrganizationsService.setAppreciationsSlackChannelId(nextChannelId(), notAdmin, organization.organizationId)
      ).rejects.toThrow(new AccessDeniedAdminOnlyException('set appreciations channel id'));
      expect(getChannelInfo).not.toHaveBeenCalled();
    });
  });
});
