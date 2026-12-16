import express from 'express';
import BayDashboardController from '../controllers/bay-dashboard.controllers.js';

/**
 * Public bay dashboard routes, read by the TV in the bay with nobody logged in.
 * Mounted above the JWT middleware in index.ts, unlike bay-dashboard-admin.routes.
 */
const bayDashboardRouter = express.Router();

bayDashboardRouter.get('/:slug/events', BayDashboardController.streamBayDashboardEvents);
bayDashboardRouter.get('/:slug/config', BayDashboardController.getBayDashboardConfig);
bayDashboardRouter.get('/:slug/countdowns', BayDashboardController.getBayDashboardCountdowns);
bayDashboardRouter.get('/:slug/calendar', BayDashboardController.getBayDashboardCalendarEvents);
bayDashboardRouter.get('/:slug/overdue-work-packages', BayDashboardController.getBayDashboardOverdueWorkPackages);
bayDashboardRouter.get('/:slug/slack-mention', BayDashboardController.getBayDashboardSlackMention);
bayDashboardRouter.get('/:slug/appreciation', BayDashboardController.getBayDashboardAppreciation);
bayDashboardRouter.get('/:slug/tier-list', BayDashboardController.getBayDashboardTierList);

export default bayDashboardRouter;
