import express from 'express';
import NotificationsController from '../controllers/notifications.controllers.js';

const notificationsRouter = express.Router();

// bay-cron calls /tick every minute; the backend's job registry decides what runs. The per-job endpoints below are
// kept for triggering a job by hand.
notificationsRouter.post('/tick', NotificationsController.tick);

notificationsRouter.post('/task-deadlines', NotificationsController.sendDailySlackNotifications);
notificationsRouter.post('/work-package-deadlines', NotificationsController.sendWorkPackageDeadlineNotifications);
notificationsRouter.post('/attendance', NotificationsController.updateScheduledAttendances);

export default notificationsRouter;
