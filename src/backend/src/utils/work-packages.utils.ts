import { Description_Bullet, Prisma, Work_Package } from '@prisma/client';
import workPackageQueryArgs from '../prisma-query-args/work-packages.query-args';
import prisma from '../prisma/prisma';
import { NotFoundException } from './errors.utils';
import { sendMessage } from '../integrations/slack';
import { wbsNumOf } from './utils';
import { CONNREFUSED } from 'node:dns';

export const calculateWorkPackageProgress = (
  deliverables: Description_Bullet[],
  expectedActivities: Description_Bullet[]
) => {
  const bullets = deliverables.concat(expectedActivities);
  return bullets.length === 0 ? 0 : Math.floor((bullets.filter((b) => b.dateTimeChecked).length / bullets.length) * 100);
};

/**
 * Gets all the work packages the given work package is blocking
 * @param initialWorkPackage the work package to get the blocking work packages for
 * @returns an array of the blocking work packages
 */
export const getBlockingWorkPackages = async (
  initialWorkPackage: Prisma.Work_PackageGetPayload<typeof workPackageQueryArgs>
) => {
  // track the wbs element ids we've seen so far so we don't update the same one multiple times
  const seenWbsElementIds: Set<number> = new Set<number>([initialWorkPackage.wbsElement.wbsElementId]);

  // blocking ids that still need to be updated
  const blockingUpdateQueue: number[] = initialWorkPackage.wbsElement.blocking.map((blocking) => blocking.wbsElementId);
  const blockingWorkPackages: Prisma.Work_PackageGetPayload<typeof workPackageQueryArgs>[] = [];
  while (blockingUpdateQueue.length > 0) {
    const currWbsId = blockingUpdateQueue.pop(); // get the next blocking and remove it from the queue

    if (!currWbsId) break; // this is more of a type check for pop becuase the while loop prevents this from not existing
    if (seenWbsElementIds.has(currWbsId)) continue; // if we've already seen it we skip it

    seenWbsElementIds.add(currWbsId);

    // get the current wbs object from prisma
    const currWbs = await prisma.wBS_Element.findUnique({
      where: { wbsElementId: currWbsId },
      include: {
        blocking: true,
        workPackage: { ...workPackageQueryArgs }
      }
    });

    if (!currWbs) throw new NotFoundException('WBS Element', currWbsId);
    if (currWbs.dateDeleted) continue; // this wbs element has been deleted so skip it
    if (!currWbs.workPackage) continue; // this wbs element is a project so skip it

    // get all the blockings of the current wbs and add them to the queue to update
    const newBlocking: number[] = currWbs.blocking.map((blocking) => blocking.wbsElementId);
    blockingUpdateQueue.push(...newBlocking);
    blockingWorkPackages.push(currWbs.workPackage);
  }

  return blockingWorkPackages;
};

/**
 * Returns a list of work packages that a given work package blocks.
 * Each work package is set out to its respective organization.
 *
 * @param wp The work package that had its time line changed
 * @returns A list of the blockedBy work packages is returned
 */
export const getWorkPackagesBlocked = async (wp: Work_Package) => {
  const wbsElement = await prisma.wBS_Element.findFirst({
    where: {
      workPackage: wp
    },
    include: {
      blocking: true
    }
  });

  if (!wbsElement) return;

  const foundWPs: Work_Package[] = [];
  for (const block of wbsElement.blocking) {
    const foundWP = await prisma.work_Package.findFirst({
      where: {
        workPackageId: block.workPackageId
      }
    });

    if (foundWP) foundWPs.push(foundWP);

    const foundWbsElement = await prisma.wBS_Element.findFirst({
      where: {
        wbsElementId: foundWP?.wbsElementId
      }
    });

    if (!foundWbsElement) continue;

    const organization = await prisma.organization.findFirst({
      where: {
        organizationId: foundWbsElement.organizationId
      }
    });

    if (!organization) continue;
    if (!organization.slackWorkspaceId) continue;

    const wbsString = `<https://finishlinebyner.com/projects/${wbsNumOf(foundWbsElement)}|${wbsNumOf(foundWbsElement)}>`;

    const message =
      wbsElement.managerId +
      ' ' +
      wbsElement.leadId +
      `The WP#${wp.workPackageId} has its timeline change, so WP#${block.workPackageId} needs to be changed accordingly`;
    sendMessage(organization.slackWorkspaceId, message, wbsString, `View WP#${block.workPackageId}`);
  }

  return foundWPs;
};
