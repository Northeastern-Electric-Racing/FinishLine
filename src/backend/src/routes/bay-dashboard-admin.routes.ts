import express from 'express';
import { body, param } from 'express-validator';
import { MAX_ROTATION_SECONDS } from 'shared';
import BayDashboardAdminController from '../controllers/bay-dashboard-admin.controllers.js';
import {
  intMinZero,
  isBayDashboardWidgetSize,
  isBayDashboardWidgetType,
  isDateOnly,
  isOptionalDateOnly,
  nonEmptyString,
  validateInputs
} from '../utils/validation.utils.js';

/**
 * Authenticated bay dashboard routes, used by the Admin Tools to read and edit what the TV displays.
 * Separated from bay-dashboard.routes because these endpoints are authenticated, while the public TV endpoints are not.
 */
const bayDashboardAdminRouter = express.Router();

bayDashboardAdminRouter.get('/admin', BayDashboardAdminController.getCurrentBayDashboardConfig);

bayDashboardAdminRouter.get('/admin/widgets', BayDashboardAdminController.getAvailableWidgets);

bayDashboardAdminRouter.get('/admin/rotation-settings', BayDashboardAdminController.getBayDashboardRotations);

bayDashboardAdminRouter.post(
  '/admin/save',
  body('slots').isArray(),
  intMinZero(body('slots.*.position')),
  isBayDashboardWidgetSize(body('slots.*.size')),
  body('slots.*.widgets').optional().isArray(),
  body('slots.*.widgets.*').isObject(),
  isBayDashboardWidgetType(body('slots.*.widgets.*.type')),
  body('slots.*.widgets.*.text').optional({ nullable: true }).isString(),
  validateInputs,
  BayDashboardAdminController.saveBayDashboardConfig
);

bayDashboardAdminRouter.post(
  '/admin/countdown/create',
  nonEmptyString(body('name')),
  isDateOnly(body('startDate')),
  isOptionalDateOnly(body('endDate')),
  body('isPrimary').isBoolean(),
  validateInputs,
  BayDashboardAdminController.createBayDashboardCountdown
);

bayDashboardAdminRouter.post(
  '/admin/countdown/:countdownId/delete',
  BayDashboardAdminController.deleteBayDashboardCountdown
);

bayDashboardAdminRouter.post(
  '/admin/countdown/:countdownId/edit',
  nonEmptyString(body('name')),
  isDateOnly(body('startDate')),
  isOptionalDateOnly(body('endDate')),
  body('isPrimary').isBoolean(),
  validateInputs,
  BayDashboardAdminController.editBayDashboardCountdown
);

bayDashboardAdminRouter.post(
  '/admin/rotation/:size/edit',
  isBayDashboardWidgetSize(param('size')),
  body('rotationSeconds').isInt({ min: 1, max: MAX_ROTATION_SECONDS }).not().isString(),
  validateInputs,
  BayDashboardAdminController.editBayDashboardRotation
);

export default bayDashboardAdminRouter;
