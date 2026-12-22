import { Request, Response, NextFunction } from 'express';
import ChangeRequestsService from '../services/change-requests.services.js';
import { validateWBS, WbsNumber } from 'shared';
import { broadcastBayDashboardUpdate } from '../utils/bay-dashboard-events.utils.js';

/**
 * Fills in what the forms and API callers send loosely for proposed work packages: 'NONE' for no stage, which the
 * database doesn't have, is stored as null, and a missing unmarked blocker flag means it wasn't checked. Covers a work
 * package's proposed changes and the work packages nested in a project's proposed changes
 * @param workPackageProposedChanges the work package's proposed changes, if any
 * @param projectProposedChanges the project's proposed changes, if any
 */
const normalizeProposedWorkPackages = (
  workPackageProposedChanges?: { stage?: string | null; timelineChangeFromUnmarkedBlocker?: boolean },
  projectProposedChanges?: {
    workPackageProposedChanges?: { stage?: string | null; timelineChangeFromUnmarkedBlocker?: boolean }[];
  }
) => {
  const proposals = [workPackageProposedChanges, ...(projectProposedChanges?.workPackageProposedChanges ?? [])];
  proposals.forEach((proposal) => {
    if (!proposal) return;
    if (proposal.stage === 'NONE') proposal.stage = null;
    if (proposal.timelineChangeFromUnmarkedBlocker === undefined) proposal.timelineChangeFromUnmarkedBlocker = false;
  });
};

export default class ChangeRequestsController {
  static async getChangeRequestByID(req: Request, res: Response, next: NextFunction) {
    try {
      const { crId } = req.params as Record<string, string>;

      const cr = await ChangeRequestsService.getChangeRequestByID(crId, req.organization);
      res.status(200).json(cr);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllChangeRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const changeRequests = await ChangeRequestsService.getAllChangeRequests(req.organization, req.currentCar?.carId);
      res.status(200).json(changeRequests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllGuestChangeRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const changeRequests = await ChangeRequestsService.getAllGuestChangeRequests(req.organization);
      res.status(200).json(changeRequests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getToReviewChangeRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const changeRequests = await ChangeRequestsService.getToReviewChangeRequests(
        req.currentUser,
        req.organization,
        req.currentCar?.carId
      );
      res.status(200).json(changeRequests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getUnreviewedChangeRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const { wbsnum } = req.query;
      let validatedWbs: WbsNumber | undefined;
      if (wbsnum) validatedWbs = validateWBS(wbsnum as string);

      const changeRequests = await ChangeRequestsService.getUnreviewedChangeRequests(
        req.currentUser,
        validatedWbs,
        req.organization,
        req.currentCar?.carId
      );
      res.status(200).json(changeRequests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getApprovedChangeRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const { wbsnum } = req.query;
      let validatedWbs: WbsNumber | undefined;
      if (wbsnum) validatedWbs = validateWBS(wbsnum as string);

      const changeRequests = await ChangeRequestsService.getApprovedChangeRequests(
        req.currentUser,
        validatedWbs,
        req.organization,
        req.currentCar?.carId
      );
      res.status(200).json(changeRequests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async reviewChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      // dateSubmitted is the version of the change request the reviewer was looking at
      const { crId, reviewNotes, accepted, dateSubmitted } = req.body;
      const id = await ChangeRequestsService.reviewChangeRequest(
        req.currentUser,
        crId,
        accepted,
        req.organization,
        reviewNotes,
        dateSubmitted ? new Date(dateSubmitted) : undefined
      );
      broadcastBayDashboardUpdate(req.organization.slug);

      res.status(200).json({ message: `Change request #${id} successfully reviewed.` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createActivationChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { wbsNum, leadId, managerId, startDate, confirmDetails } = req.body;

      const id = await ChangeRequestsService.createActivationChangeRequest(
        req.currentUser,
        wbsNum.carNumber,
        wbsNum.projectNumber,
        wbsNum.workPackageNumber,
        leadId,
        managerId,
        startDate,
        confirmDetails,
        req.organization
      );
      res.status(200).json({ message: `Successfully created activation change request with id #${id}` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createStageGateChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { wbsNum, confirmDone, dateCompleted } = req.body;
      const id = await ChangeRequestsService.createStageGateChangeRequest(
        req.currentUser,
        wbsNum.carNumber,
        wbsNum.projectNumber,
        wbsNum.workPackageNumber,
        confirmDone,
        new Date(dateCompleted),
        req.organization
      );
      res.status(200).json({ message: `Successfully created stage gate request with id #${id}` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createBudgetChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { otherReasonId, accountCodeId, proposedBudget } = req.body;
      const cr = await ChangeRequestsService.createBudgetChangeRequest(
        req.currentUser,
        proposedBudget,
        req.organization,
        otherReasonId,
        accountCodeId
      );
      res.status(200).json(cr);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createStandardChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { wbsNum, why, requestedReviewerId, projectProposedChanges, workPackageProposedChanges } = req.body;
      normalizeProposedWorkPackages(workPackageProposedChanges, projectProposedChanges);

      const createdCR = await ChangeRequestsService.createStandardChangeRequest(
        req.currentUser,
        wbsNum.carNumber,
        wbsNum.projectNumber,
        wbsNum.workPackageNumber,
        why,
        req.organization,
        requestedReviewerId,
        projectProposedChanges,
        workPackageProposedChanges
      );
      res.status(200).json(createdCR);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async deleteChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { crId } = req.params as Record<string, string>;

      await ChangeRequestsService.deleteChangeRequest(req.currentUser, crId, req.organization);
      res.status(200).json({ message: `Successfully deleted change request #${crId}` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async requestCRReview(req: Request, res: Response, next: NextFunction) {
    try {
      const { userIds } = req.body;
      const { crId } = req.params as Record<string, string>;

      await ChangeRequestsService.requestCRReview(req.currentUser, userIds, crId, req.organization);
      res.status(200).json({ message: `Successfully requested reviewer(s) to change request #${crId}` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async resubmitChangeRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { crId } = req.params as Record<string, string>;
      const { why, projectProposedChanges, workPackageProposedChanges } = req.body;
      normalizeProposedWorkPackages(workPackageProposedChanges, projectProposedChanges);

      await ChangeRequestsService.resubmitChangeRequest(
        req.currentUser,
        crId,
        why,
        req.organization,
        projectProposedChanges,
        workPackageProposedChanges
      );
      res.sendStatus(204);
    } catch (error: unknown) {
      next(error);
    }
  }
}
