import { Description_Bullet, Prisma, WBS_Element, WBS_Element_Status, Work_Package_Template } from '@prisma/client';
import prisma from '../prisma/prisma.js';
import { HttpException, NotFoundException } from './errors.utils.js';
import { WbsNumber, User } from 'shared';
import { wbsNumOf } from './utils.js';

export const calculateWorkPackageProgress = (
  deliverables: Description_Bullet[],
  expectedActivities: Description_Bullet[]
) => {
  const bullets = deliverables.concat(expectedActivities);
  return bullets.length === 0 ? 0 : Math.floor((bullets.filter((b) => b.dateTimeChecked).length / bullets.length) * 100);
};

/**
 * Gets the wbs element ids of every work package transitively blocked by the given work package, nearest first.
 * Walks one level of the blocking chain per query, so the cost follows the chain's depth rather than the org's size.
 * Deleted work packages are skipped and not walked past. A chain that loops back to the start just stops there.
 * @param initialWbsElementId the wbs element id of the work package to start from
 * @param organizationId the organization the work package belongs to
 * @returns the wbs element ids of the blocked work packages, in the order the walk reached them
 */
export const getBlockingWorkPackages = async (initialWbsElementId: string, organizationId: string): Promise<string[]> => {
  const seenWbsElementIds = new Set<string>([initialWbsElementId]);
  const blockingWbsElementIds: string[] = [];
  let level: string[] = [initialWbsElementId];

  while (level.length > 0) {
    const elements = await prisma.wBS_Element.findMany({
      where: { wbsElementId: { in: level }, organizationId },
      select: { wbsElementId: true, dateDeleted: true, blocking: { select: { wbsElementId: true } } }
    });
    // keep the level's order: findMany with `in` doesn't
    const elementsById = new Map(elements.map((element) => [element.wbsElementId, element]));

    const nextLevel: string[] = [];
    for (const wbsElementId of level) {
      const element = elementsById.get(wbsElementId);
      if (!element || element.dateDeleted) continue;
      if (wbsElementId !== initialWbsElementId) blockingWbsElementIds.push(wbsElementId);

      for (const { wbsElementId: blockedId } of element.blocking) {
        if (seenWbsElementIds.has(blockedId)) continue;
        seenWbsElementIds.add(blockedId);
        nextLevel.push(blockedId);
      }
    }
    level = nextLevel;
  }

  return blockingWbsElementIds;
};

/** A user to notify, with the settings that hold their Slack id */
export type BlockedWorkPackageRecipient = Prisma.UserGetPayload<{ include: { userSettings: true } }>;

/** A work package directly blocked by a work package whose timeline changed, and who to notify about it */
export interface BlockedWorkPackage {
  wbsElementId: string;
  wbsNum: WbsNumber;
  name: string;
  projectName: string;
  /** the work package's lead and manager, and its teams' heads and leads, each user once */
  recipients: BlockedWorkPackageRecipient[];
  /** the Slack channels of the work package's teams, each channel once */
  slackChannelIds: string[];
}

/** The work packages blocked by a changed work package, and everyone to notify about them */
export interface BlockedWorkPackagesResult {
  workPackages: BlockedWorkPackage[];
  /** everyone to notify across all the blocked work packages, each user once */
  recipients: BlockedWorkPackageRecipient[];
  /** every Slack channel across all the blocked work packages, each channel once */
  slackChannelIds: string[];
}

/**
 * Finds the work packages directly blocked by the given work package, including ones in other projects,
 * along with who to notify about each one: its lead and manager, its teams' heads and leads, and its teams' Slack channels.
 * Deleted work packages and archived teams are skipped.
 * @param wbsElementId the wbs element id of the work package whose timeline changed
 * @param organizationId the organization the work package belongs to
 * @returns the blocked work packages and their deduplicated recipients and channels, all empty if it blocks nothing
 */
export const getWorkPackagesBlockedBy = async (
  wbsElementId: string,
  organizationId: string
): Promise<BlockedWorkPackagesResult> => {
  const changedElement = await prisma.wBS_Element.findUnique({
    where: { wbsElementId },
    select: {
      organizationId: true,
      blocking: {
        where: { wbsElement: { dateDeleted: null, status: { not: WBS_Element_Status.COMPLETE } } },
        select: {
          wbsElement: {
            select: {
              wbsElementId: true,
              carNumber: true,
              projectNumber: true,
              workPackageNumber: true,
              name: true,
              lead: { include: { userSettings: true } },
              manager: { include: { userSettings: true } }
            }
          },
          project: {
            select: {
              wbsElement: { select: { name: true } },
              teams: {
                where: { dateArchived: null },
                select: {
                  slackId: true,
                  head: { include: { userSettings: true } },
                  leads: { include: { userSettings: true } }
                }
              }
            }
          }
        }
      }
    }
  });

  if (!changedElement || changedElement.organizationId !== organizationId) {
    return { workPackages: [], recipients: [], slackChannelIds: [] };
  }

  // keyed by id so a user or channel shared by several work packages or teams is only returned once
  const allRecipients = new Map<string, BlockedWorkPackageRecipient>();
  const allSlackChannelIds = new Set<string>();

  const workPackages = changedElement.blocking.map(({ wbsElement, project }) => {
    const recipients = new Map<string, BlockedWorkPackageRecipient>();
    const slackChannelIds = new Set<string>();

    const people = [wbsElement.lead, wbsElement.manager];
    for (const team of project.teams) {
      people.push(team.head, ...team.leads);
      if (team.slackId) {
        slackChannelIds.add(team.slackId);
        allSlackChannelIds.add(team.slackId);
      }
    }
    for (const person of people) {
      if (!person) continue;
      recipients.set(person.userId, person);
      allRecipients.set(person.userId, person);
    }

    return {
      wbsElementId: wbsElement.wbsElementId,
      wbsNum: wbsNumOf(wbsElement),
      name: wbsElement.name,
      projectName: project.wbsElement.name,
      recipients: Array.from(recipients.values()),
      slackChannelIds: Array.from(slackChannelIds)
    };
  });

  return {
    workPackages,
    recipients: Array.from(allRecipients.values()),
    slackChannelIds: Array.from(allSlackChannelIds)
  };
};

interface WorkPackageTemplateWithBlocking extends Work_Package_Template {
  blocking: Work_Package_Template[];
}

export const deleteBlockingTemplates = async (workPackageTemplate: WorkPackageTemplateWithBlocking, submitter: User) => {
  const seenWorkPackageTemplateIds: Set<string> = new Set<string>(workPackageTemplate.wbsElementTemplateId);

  // blocking ids that still need to be updated
  const blockingIdUpdateQueue: string[] = workPackageTemplate.blocking.map(
    (blocking: Work_Package_Template) => blocking.wbsElementTemplateId
  );

  while (blockingIdUpdateQueue.length > 0) {
    const currentBlockingId = blockingIdUpdateQueue.pop();

    if (!currentBlockingId) break;
    if (seenWorkPackageTemplateIds.has(currentBlockingId)) continue; // if we've already seen it we skip it

    seenWorkPackageTemplateIds.add(currentBlockingId);

    // gets the current blocking work package template
    const currentBlocking = await prisma.work_Package_Template.findUnique({
      where: {
        wbsElementTemplateId: currentBlockingId
      },
      include: {
        blocking: true,
        wbsElementTemplate: true
      }
    });

    if (currentBlocking?.wbsElementTemplateId === workPackageTemplate.wbsElementTemplateId) {
      throw new HttpException(400, 'Circular dependency detected');
    }

    if (!currentBlocking) throw new NotFoundException('Work Package Template', currentBlockingId);
    if (currentBlocking.wbsElementTemplate.dateDeleted) continue; // skip if this work package template has been deleted
    const newBlocking: string[] = currentBlocking.blocking.map((blocking) => blocking.wbsElementTemplateId);
    blockingIdUpdateQueue.push(...newBlocking);

    const dateDeleted = new Date();

    // delete the work package template
    await prisma.work_Package_Template.update({
      where: {
        wbsElementTemplateId: currentBlockingId
      },
      data: {
        wbsElementTemplate: {
          update: {
            dateDeleted,
            userDeleted: {
              connect: {
                userId: submitter.userId
              }
            }
          }
        }
      }
    });
  }
};

export const validateBlockedBys = async (
  blockedBy: WbsNumber[],
  organizationId: string,
  carNumber: number
): Promise<WBS_Element[]> => {
  blockedBy.forEach((dep: WbsNumber) => {
    if (dep.workPackageNumber === 0) {
      throw new HttpException(400, 'A Project cannot be a Blocker');
    }
    if (dep.carNumber !== carNumber) {
      throw new HttpException(400, 'A Blocker cannot be from a car number different from the carNumber input');
    }
  });

  const blockedByWBSElems: (WBS_Element | null)[] = await Promise.all(
    blockedBy.map(async (ele: WbsNumber) => {
      return await prisma.wBS_Element.findUnique({
        where: {
          wbsNumber: {
            carNumber: ele.carNumber,
            projectNumber: ele.projectNumber,
            workPackageNumber: ele.workPackageNumber,
            organizationId
          }
        }
      });
    })
  );

  // populate blockedByIds with the element ID's
  // and return error 400 if any elems are null
  const blockedByIds: WBS_Element[] = [];

  blockedByWBSElems.forEach((elem) => {
    if (!elem) {
      throw new HttpException(400, 'One of the blockers was not found.');
    } else {
      blockedByIds.push(elem);
    }
  });

  return blockedByIds;
};

export const validateBlockedByTemplates = async (
  blockedByIds: string[],
  originalTemplateId: string
): Promise<Work_Package_Template[]> => {
  const blockedByTemplates = await prisma.work_Package_Template.findMany({
    where: {
      wbsElementTemplateId: {
        in: blockedByIds
      }
    }
  });

  if (blockedByTemplates.length !== blockedByIds.length) {
    throw new HttpException(400, 'One of the blockers is not a Work Package Template.');
  }

  if (blockedByIds.includes(originalTemplateId)) {
    throw new HttpException(400, 'A Work Package Template cannot block itself.');
  }

  return blockedByTemplates;
};
