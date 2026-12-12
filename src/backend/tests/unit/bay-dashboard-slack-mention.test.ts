import { Organization, User } from '@prisma/client';
import { Mock, vi } from 'vitest';
import SlackServices, { SlackAppMentionEvent, SlackMessageEvent } from '../../src/services/slack.services.js';
import BayDashboardService from '../../src/services/bay-dashboard.services.js';
import { DeletedException, NotFoundException } from '../../src/utils/errors.utils.js';
import { extractBayDashboardMessage, slackMarkupToString, SlackRichTextNode } from '../../src/utils/slack.utils.js';
import { batmanAppAdmin, member } from '../test-data/users.test-data.js';
import { createTestOrganization, createTestUser, resetUsers } from '../test-utils.js';
import prisma from '../../src/prisma/prisma.js';
import { getChannelName, getUserName, reactToMessage, sendEphemeralMessage } from '../../src/integrations/slack.js';

vi.mock('../../src/integrations/slack.js', () => ({
  getChannelName: vi.fn(),
  getUserName: vi.fn(),
  reactToMessage: vi.fn(),
  sendEphemeralMessage: vi.fn()
}));

const WORKSPACE_ID = 'T0WORKSPACE';
const BOT_ID = 'U0BOT';
const SENDER_SLACK_ID = 'U0SENDER';
const CHANNEL_ID = 'C0GENERAL';

describe('extractBayDashboardMessage', () => {
  it('returns the text after the keyword', () => {
    expect(extractBayDashboardMessage(' /bay-dashboard Pizza in the bay at 6!')).toBe('Pizza in the bay at 6!');
  });

  it('finds the keyword anywhere and keeps the rest of the message', () => {
    expect(extractBayDashboardMessage('Pizza in the bay /bay-dashboard at 6!')).toBe('Pizza in the bay at 6!');
  });

  it('ignores case', () => {
    expect(extractBayDashboardMessage('/Bay-Dashboard hi')).toBe('hi');
  });

  it('returns undefined when the keyword is missing or only part of a word', () => {
    expect(extractBayDashboardMessage('hey can you help')).toBeUndefined();
    expect(extractBayDashboardMessage('/bay-dashboards hi')).toBeUndefined();
    expect(extractBayDashboardMessage('a/bay-dashboard hi')).toBeUndefined();
  });

  it('returns an empty message when only the keyword was sent', () => {
    expect(extractBayDashboardMessage('  /bay-dashboard  ')).toBe('');
  });

  it('puts the message on one line, since the small widget only fits two', () => {
    expect(extractBayDashboardMessage('/bay-dashboard  line   one \n\n\n\n line two')).toBe('line one line two');
  });

  it('drops punctuation right after the keyword', () => {
    expect(extractBayDashboardMessage('/bay-dashboard: Pizza at 6')).toBe('Pizza at 6');
    expect(extractBayDashboardMessage('/bay-dashboard - Pizza at 6')).toBe('- Pizza at 6');
    expect(extractBayDashboardMessage('/bay-dashboard-foo hi')).toBeUndefined();
  });
});

describe('slackMarkupToString', () => {
  it('replaces labelled markup with its label and drops unlabelled mentions', () => {
    expect(slackMarkupToString('<@U0BOT> /bay-dashboard see <#C1|general> and <https://x.com|this>')).toBe(
      ' /bay-dashboard see general and this'
    );
  });

  it('keeps bare links and broadcasts readable and decodes escaped characters', () => {
    expect(slackMarkupToString('<!here> Pizza &amp; wings &lt;3 at <https://x.com>')).toBe(
      '@here Pizza & wings <3 at https://x.com'
    );
  });
});

describe('Bay Dashboard Slack Mentions', () => {
  let organization: Organization;
  let sender: User;

  const section = (...elements: SlackRichTextNode[]): SlackRichTextNode[] => [
    { type: 'rich_text', elements: [{ type: 'rich_text_section', elements }] }
  ];

  const mentionEvent = (text: string, overrides: Partial<SlackAppMentionEvent> = {}): SlackAppMentionEvent => ({
    type: 'app_mention',
    user: SENDER_SLACK_ID,
    text: `<@${BOT_ID}> ${text}`,
    ts: `${Date.now()}.000100`,
    channel: CHANNEL_ID,
    blocks: section({ type: 'user', user_id: BOT_ID }, { type: 'text', text: ` ${text}` }),
    ...overrides
  });

  const handle = (event: SlackAppMentionEvent) => SlackServices.handleBayDashboardMention(event, WORKSPACE_ID, BOT_ID);

  const linkSlack = (user: User, slackId: string) => prisma.user_Settings.create({ data: { userId: user.userId, slackId } });

  beforeEach(async () => {
    vi.clearAllMocks();
    organization = await createTestOrganization();
    organization = await prisma.organization.update({
      where: { organizationId: organization.organizationId },
      data: { slackWorkspaceId: WORKSPACE_ID }
    });
    sender = await createTestUser(member, organization.organizationId);
    await linkSlack(sender, SENDER_SLACK_ID);
    (getUserName as Mock).mockResolvedValue('Someone');
    (getChannelName as Mock).mockResolvedValue('general');
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('posting from Slack', () => {
    it('saves the message for the sender, reacts, and returns the slug to update', async () => {
      const event = mentionEvent('/bay-dashboard Pizza in the bay at 6!');

      await expect(handle(event)).resolves.toBe(organization.slug);

      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention).toMatchObject({
        message: 'Pizza in the bay at 6!',
        sender: { firstName: member.firstName, lastName: member.lastName }
      });
      expect(reactToMessage).toHaveBeenCalledWith(CHANNEL_ID, event.ts, 'white_check_mark');
      expect(sendEphemeralMessage).not.toHaveBeenCalled();
    });

    it('resolves other mentions in the message to names', async () => {
      const event = mentionEvent('', {
        blocks: section(
          { type: 'user', user_id: BOT_ID },
          { type: 'text', text: ' /bay-dashboard thanks ' },
          { type: 'user', user_id: 'U0OTHER' },
          { type: 'text', text: ' for the help ' },
          { type: 'emoji', name: 'tada', unicode: '1f389' }
        )
      });

      await handle(event);

      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention?.message).toBe('thanks @Someone for the help 🎉');
    });

    it('shows dates and multi-code-point emoji readably', async () => {
      const event = mentionEvent('', {
        blocks: section(
          { type: 'user', user_id: BOT_ID },
          { type: 'text', text: ' /bay-dashboard demo on ' },
          // 2026-12-15 17:00 UTC, which is still Dec 15 in Boston
          { type: 'date', timestamp: 1797354000 },
          { type: 'text', text: ' ' },
          { type: 'emoji', name: 'flag-us', unicode: '1f1fa-1f1f8' }
        )
      });

      await handle(event);

      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention?.message).toBe('demo on Dec 15 🇺🇸');
    });

    it('falls back to the raw text when the event has no blocks', async () => {
      await handle(mentionEvent('/bay-dashboard plain text', { blocks: undefined }));

      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention?.message).toBe('plain text');
    });

    it('shows the newest message', async () => {
      await handle(mentionEvent('/bay-dashboard first', { ts: '1.000100' }));
      await handle(mentionEvent('/bay-dashboard second', { ts: '2.000100' }));

      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention?.message).toBe('second');
    });

    it('saves a message Slack delivers twice only once', async () => {
      const event = mentionEvent('/bay-dashboard once');

      await handle(event);
      await handle(event);

      await expect(
        prisma.bay_Dashboard_Slack_Mention.count({ where: { organizationId: organization.organizationId } })
      ).resolves.toBe(1);
    });
  });

  describe('what is ignored or refused', () => {
    const expectNothingSaved = async () => expect(prisma.bay_Dashboard_Slack_Mention.count()).resolves.toBe(0);

    it('ignores mentions without the keyword, without replying', async () => {
      await expect(handle(mentionEvent('can you help?'))).resolves.toBeUndefined();

      await expectNothingSaved();
      expect(sendEphemeralMessage).not.toHaveBeenCalled();
    });

    it('ignores messages from bots', async () => {
      await expect(handle(mentionEvent('/bay-dashboard hi', { bot_id: 'B0OTHER' }))).resolves.toBeUndefined();

      await expectNothingSaved();
    });

    it('tells the sender how to use it when the message is empty', async () => {
      await expect(handle(mentionEvent('/bay-dashboard'))).resolves.toBeUndefined();

      await expectNothingSaved();
      expect(sendEphemeralMessage).toHaveBeenCalledWith(
        CHANNEL_ID,
        undefined,
        SENDER_SLACK_ID,
        expect.stringContaining('/bay-dashboard'),
        expect.any(Array)
      );
    });

    it('refuses a message too long for the widget', async () => {
      await expect(handle(mentionEvent(`/bay-dashboard ${'a'.repeat(91)}`))).resolves.toBeUndefined();

      await expectNothingSaved();
      expect(sendEphemeralMessage).toHaveBeenCalledWith(
        CHANNEL_ID,
        undefined,
        SENDER_SLACK_ID,
        expect.stringContaining('91 characters'),
        expect.any(Array)
      );
    });

    it('refuses a Slack user not linked to a FinishLine member, replying in their thread', async () => {
      const event = mentionEvent('/bay-dashboard hi', { user: 'U0STRANGER', thread_ts: '1.000001' });

      await expect(handle(event)).resolves.toBeUndefined();

      await expectNothingSaved();
      expect(sendEphemeralMessage).toHaveBeenCalledWith(
        CHANNEL_ID,
        '1.000001',
        'U0STRANGER',
        expect.stringContaining("isn't linked"),
        expect.any(Array)
      );
    });

    it('refuses a linked user whose organization uses a different Slack workspace', async () => {
      await expect(
        SlackServices.handleBayDashboardMention(mentionEvent('/bay-dashboard hi'), 'T0OTHER', BOT_ID)
      ).resolves.toBeUndefined();

      await expectNothingSaved();
    });

    it('refuses a linked user once their organization is deleted', async () => {
      await prisma.organization.update({
        where: { organizationId: organization.organizationId },
        data: { dateDeleted: new Date() }
      });

      await expect(handle(mentionEvent('/bay-dashboard hi'))).resolves.toBeUndefined();

      await expectNothingSaved();
    });
  });

  describe('editing and deleting a post in Slack', () => {
    const POSTED_TS = '1765400000.000100';

    const post = async (text: string, ts = POSTED_TS) => {
      await handle(mentionEvent(text, { ts }));
    };

    const editEvent = (text: string, ts = POSTED_TS): SlackMessageEvent => ({
      type: 'message',
      subtype: 'message_changed',
      channel: CHANNEL_ID,
      event_ts: '1765400100.000100',
      channel_type: 'channel',
      message: {
        user: SENDER_SLACK_ID,
        text: `<@${BOT_ID}> ${text}`,
        ts,
        blocks: section({ type: 'user', user_id: BOT_ID }, { type: 'text', text: ` ${text}` })
      }
    });

    const deleteEvent = (ts = POSTED_TS): SlackMessageEvent => ({
      type: 'message',
      subtype: 'message_deleted',
      channel: CHANNEL_ID,
      event_ts: '1765400100.000100',
      channel_type: 'channel',
      previous_message: { user: SENDER_SLACK_ID, ts }
    });

    const shown = () => BayDashboardService.getBayDashboardSlackMention(organization.slug);
    const change = (event: SlackMessageEvent) => SlackServices.handleBayDashboardMentionChange(event, BOT_ID);

    it('shows the edited message', async () => {
      await post('/bay-dashboard Pizza at 6');

      await expect(change(editEvent('/bay-dashboard Pizza at 7'))).resolves.toBe(organization.slug);

      await expect(shown()).resolves.toMatchObject({ message: 'Pizza at 7' });
    });

    it("doesn't update the TV when an edit leaves the text the same, like a link preview", async () => {
      await post('/bay-dashboard Pizza at 6');

      await expect(change(editEvent('/bay-dashboard Pizza at 6'))).resolves.toBeUndefined();
    });

    it('removes the post when the keyword is edited out, going back to the previous post', async () => {
      await post('/bay-dashboard first', '1765400000.000001');
      await post('/bay-dashboard second');

      await expect(change(editEvent('never mind'))).resolves.toBe(organization.slug);

      await expect(shown()).resolves.toMatchObject({ message: 'first' });
    });

    it('keeps the original message and tells the sender when an edit makes it too long', async () => {
      await post('/bay-dashboard Pizza at 6');

      await expect(change(editEvent(`/bay-dashboard ${'a'.repeat(91)}`))).resolves.toBeUndefined();

      await expect(shown()).resolves.toMatchObject({ message: 'Pizza at 6' });
      expect(sendEphemeralMessage).toHaveBeenLastCalledWith(
        CHANNEL_ID,
        undefined,
        SENDER_SLACK_ID,
        expect.stringContaining('still showing your original message'),
        expect.any(Array)
      );
    });

    it('removes a deleted post, going back to the previous post', async () => {
      await post('/bay-dashboard first', '1765400000.000001');
      await post('/bay-dashboard second');

      await expect(change(deleteEvent())).resolves.toBe(organization.slug);

      await expect(shown()).resolves.toMatchObject({ message: 'first' });
    });

    it('shows nothing once the only post is deleted', async () => {
      await post('/bay-dashboard only');

      await change(deleteEvent());

      await expect(shown()).resolves.toBeNull();
    });

    it('ignores edits and deletes of messages that never posted', async () => {
      await expect(change(editEvent('/bay-dashboard added later', '1.000001'))).resolves.toBeUndefined();
      await expect(change(deleteEvent('1.000001'))).resolves.toBeUndefined();

      await expect(prisma.bay_Dashboard_Slack_Mention.count()).resolves.toBe(0);
    });

    it('ignores an edit of a post that was already deleted', async () => {
      await post('/bay-dashboard gone');
      await change(deleteEvent());

      await expect(change(editEvent('/bay-dashboard back again'))).resolves.toBeUndefined();

      await expect(shown()).resolves.toBeNull();
    });

    it('ignores other message events', async () => {
      await post('/bay-dashboard hi');

      await expect(
        change({ type: 'message', channel: CHANNEL_ID, event_ts: '1.0', channel_type: 'channel', text: 'hello' })
      ).resolves.toBeUndefined();
    });
  });

  describe('Get Bay Dashboard Slack Mention', () => {
    it('returns null when nobody has posted', async () => {
      await expect(BayDashboardService.getBayDashboardSlackMention(organization.slug)).resolves.toBeNull();
    });

    it("doesn't return another organization's messages", async () => {
      const admin = await createTestUser(batmanAppAdmin, organization.organizationId);
      const other = await prisma.organization.create({
        data: {
          name: 'Other Org',
          slug: 'other-org',
          userCreatedId: admin.userId,
          users: { connect: { userId: admin.userId } }
        }
      });
      await BayDashboardService.createBayDashboardSlackMention(other.organizationId, admin.userId, 'elsewhere', 'C1', '1.1');

      await expect(BayDashboardService.getBayDashboardSlackMention(organization.slug)).resolves.toBeNull();
    });

    it('fails for a slug that does not belong to an organization', async () => {
      await expect(BayDashboardService.getBayDashboardSlackMention('missing')).rejects.toThrow(
        new NotFoundException('Organization', 'missing')
      );
    });

    it('fails for a deleted organization', async () => {
      await prisma.organization.update({
        where: { organizationId: organization.organizationId },
        data: { dateDeleted: new Date() }
      });

      await expect(BayDashboardService.getBayDashboardSlackMention(organization.slug)).rejects.toThrow(
        new DeletedException('Organization', organization.slug)
      );
    });
  });
});
