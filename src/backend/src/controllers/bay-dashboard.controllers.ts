import { NextFunction, Request, Response } from 'express';
import BayDashboardService from '../services/bay-dashboard.services.js';
import { addBayDashboardClient, removeBayDashboardClient } from '../utils/bay-dashboard-events.utils.js';

export default class BayDashboardController {
  /**
   * Returns the config the TV in the bay should be displaying, or null if the organization has never saved one.
   */
  static async getBayDashboardConfig(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const config = await BayDashboardService.getBayDashboardConfig(slug);

      res.status(200).json(config);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Returns the organization's non-deleted bay dashboard countdowns.
   */
  static async getBayDashboardCountdowns(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const countdowns = await BayDashboardService.getBayDashboardCountdowns(slug);

      res.status(200).json(countdowns);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Returns the organization's scheduled events for the TV's calendar widget.
   */
  static async getBayDashboardCalendarEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const events = await BayDashboardService.getBayDashboardCalendarEvents(slug);

      res.status(200).json(events);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Returns the organization's overdue work packages for the TV's overdue widget.
   */
  static async getBayDashboardOverdueWorkPackages(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const workPackages = await BayDashboardService.getBayDashboardOverdueWorkPackages(slug);

      res.status(200).json(workPackages);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Returns the newest message posted from Slack for the TV's @bay-dashboard widget, or null if nobody has posted one.
   */
  static async getBayDashboardSlackMention(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const mention = await BayDashboardService.getBayDashboardSlackMention(slug);

      res.status(200).json(mention);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Returns the newest message in the organization's appreciations Slack channel for the TV's appreciations widget,
   * or null if there isn't one.
   */
  static async getBayDashboardAppreciation(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const appreciation = await BayDashboardService.getBayDashboardAppreciation(slug);

      res.status(200).json(appreciation);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Returns each active team's head ranked by their team's overdue work package count for the TV's tier list widget.
   */
  static async getBayDashboardTierList(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      const tierList = await BayDashboardService.getBayDashboardTierList(slug);

      res.status(200).json(tierList);
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Opens a Server-Sent Events stream that emits an empty update event whenever this
   * org's bay dashboard config changes, so the TV can refetch without manually refreshing.
   */
  static async streamBayDashboardEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as Record<string, string>;

      // reject unknown slugs so made-up URLs can't hold open connections
      await BayDashboardService.getOrganizationBySlug(slug);
      if (req.socket.destroyed) return;

      if (!addBayDashboardClient(slug, res)) {
        res.status(503).json({ message: 'Too many bay dashboard listeners' });
        return;
      }

      res.status(200).set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      });

      res.flushHeaders();
      res.write(': connected\n\n');

      res.on('close', () => removeBayDashboardClient(slug, res));
    } catch (error: unknown) {
      next(error);
    }
  }
}
