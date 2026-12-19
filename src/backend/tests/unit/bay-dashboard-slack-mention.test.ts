import { Organization, User } from '@prisma/client';
import SlackServices from '../../src/services/slack.services.js';
import BayDashboardService from '../../src/services/bay-dashboard.services.js';
import { DeletedException, NotFoundException } from '../../src/utils/errors.utils.js';
import { slackCommandTextToMessage } from '../../src/utils/slack.utils.js';
import { batmanAppAdmin, member } from '../test-data/users.test-data.js';
import { createTestOrganization, createTestUser, resetUsers } from '../test-utils.js';
import prisma from '../../src/prisma/prisma.js';

const WORKSPACE_ID = 'T0WORKSPACE';
const SENDER_SLACK_ID = 'U0SENDER';

describe('slackCommandTextToMessage', () => {
  it('replaces labelled markup with its label and drops unlabelled mentions', () => {
    expect(slackCommandTextToMessage('<@U0BOT> see <#C1|general> and <https://x.com|this>')).toBe('see general and this');
  });

  it('keeps bare links and broadcasts readable and decodes escaped characters', () => {
    expect(slackCommandTextToMessage('<!here> Pizza &amp; wings &lt;3 at <https://x.com>')).toBe(
      '@here Pizza & wings <3 at https://x.com'
    );
  });

  it('puts the message on one line, since the small widget only fits two', () => {
    expect(slackCommandTextToMessage('  line   one \n\n\n\n line two  ')).toBe('line one line two');
  });

  it('returns an empty message when only whitespace was typed', () => {
    expect(slackCommandTextToMessage('  \n ')).toBe('');
  });
});

describe('Bay Dashboard Slack Command', () => {
  let organization: Organization;
  let sender: User;

  const handle = (text: string, slackUserId = SENDER_SLACK_ID, slackWorkspaceId = WORKSPACE_ID) =>
    SlackServices.handleBayDashboardCommand(slackUserId, slackWorkspaceId, text);

  const linkSlack = (user: User, slackId: string) => prisma.user_Settings.create({ data: { userId: user.userId, slackId } });

  const expectNothingSaved = async () => {
    await expect(prisma.bay_Dashboard_Slack_Mention.count()).resolves.toBe(0);
  };

  beforeEach(async () => {
    organization = await createTestOrganization();
    organization = await prisma.organization.update({
      where: { organizationId: organization.organizationId },
      data: { slackWorkspaceId: WORKSPACE_ID }
    });
    sender = await createTestUser(member, organization.organizationId);
    await linkSlack(sender, SENDER_SLACK_ID);
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('posting from Slack', () => {
    it('saves the message for the sender, confirms it, and returns the slug to update', async () => {
      const result = await handle('Pizza in the bay at 6!');

      expect(result).toEqual({
        reply: ':white_check_mark: Posted to the bay dashboard: "Pizza in the bay at 6!"',
        slug: organization.slug
      });
      await expect(BayDashboardService.getBayDashboardSlackMention(organization.slug)).resolves.toEqual({
        message: 'Pizza in the bay at 6!',
        sender: { firstName: sender.firstName, lastName: sender.lastName },
        createdAt: expect.any(Date)
      });
    });

    it('cleans up Slack markup before saving, and escapes it in the confirmation', async () => {
      const result = await handle('<!here> Pizza &amp; wings &lt;3');

      expect(result.reply).toBe(':white_check_mark: Posted to the bay dashboard: "@here Pizza &amp; wings &lt;3"');
      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention?.message).toBe('@here Pizza & wings <3');
    });

    it('shows the newest message', async () => {
      await handle('first');
      await handle('second');

      const mention = await BayDashboardService.getBayDashboardSlackMention(organization.slug);
      expect(mention?.message).toBe('second');
    });
  });

  describe('what is refused', () => {
    it('tells the sender how to use it when the message is empty', async () => {
      const result = await handle('   ');

      expect(result.slug).toBeUndefined();
      expect(result.reply).toContain('/bay-dashboard Pizza in the bay at 6!');
      await expectNothingSaved();
    });

    it('refuses a message too long for the widget', async () => {
      const result = await handle('a'.repeat(91));

      expect(result.slug).toBeUndefined();
      expect(result.reply).toContain('91 characters');
      await expectNothingSaved();
    });

    it('allows a message exactly as long as the widget fits', async () => {
      const result = await handle('a'.repeat(90));

      expect(result.slug).toBe(organization.slug);
    });

    it('refuses a Slack user not linked to a FinishLine member', async () => {
      const result = await handle('hi', 'U0STRANGER');

      expect(result.slug).toBeUndefined();
      expect(result.reply).toContain("isn't linked");
      await expectNothingSaved();
    });

    it('refuses a linked user whose organization uses a different Slack workspace', async () => {
      const result = await handle('hi', SENDER_SLACK_ID, 'T0OTHER');

      expect(result.slug).toBeUndefined();
      await expectNothingSaved();
    });

    it('refuses a linked user once their organization is deleted', async () => {
      await prisma.organization.update({
        where: { organizationId: organization.organizationId },
        data: { dateDeleted: new Date() }
      });

      const result = await handle('hi');

      expect(result.slug).toBeUndefined();
      await expectNothingSaved();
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
      await BayDashboardService.createBayDashboardSlackMention(other.organizationId, admin.userId, 'elsewhere');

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
