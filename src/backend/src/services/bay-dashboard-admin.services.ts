import { Bay_Dashboard_Widget_Type, Organization } from '@prisma/client';
import {
  AvailableBayDashboardWidgets,
  BayDashboardConfig,
  BayDashboardCountdown,
  BayDashboardRotation,
  BayDashboardSlotCreateArgs,
  BayDashboardWidgetSize,
  BayDashboardWidgetType,
  isHead,
  TEXT_FIELD_MAX_LENGTH,
  User
} from 'shared';
import prisma from '../prisma/prisma.js';
import {
  getBayDashboardConfigQueryArgs,
  getBayDashboardCountdownQueryArgs,
  getBayDashboardRotationQueryArgs
} from '../prisma-query-args/bay-dashboard.query-args.js';
import {
  bayDashboardConfigTransformer,
  bayDashboardCountdownTransformer,
  bayDashboardRotationTransformer,
  bayDashboardWidgetSizeTransformer,
  bayDashboardWidgetTypeTransformer,
  rotationSecondsFor
} from '../transformers/bay-dashboard.transformer.js';
import { getRotationSecondsBySize } from './bay-dashboard.services.js';
import { widgetDetails } from '../utils/bay-dashboard.utils.js';
import {
  AccessDeniedException,
  DeletedException,
  HttpException,
  InvalidOrganizationException,
  NotFoundException
} from '../utils/errors.utils.js';
import { userHasPermission } from '../utils/users.utils.js';

// the slots the TV can render, keyed by position (0 = left large, 1 = right medium, 2 = right small).
const SLOT_SIZE_BY_POSITION: Record<number, BayDashboardWidgetSize> = {
  0: BayDashboardWidgetSize.LARGE,
  1: BayDashboardWidgetSize.MEDIUM,
  2: BayDashboardWidgetSize.SMALL
};

// the widgets the TV shows when nothing has been chosen, keyed by position
const DEFAULT_WIDGET_TYPE_BY_POSITION: Record<number, BayDashboardWidgetType> = {
  0: BayDashboardWidgetType.CALENDAR,
  1: BayDashboardWidgetType.OVERDUE_WORK_PACKAGES,
  2: BayDashboardWidgetType.TEXT_FIELD
};

export default class BayDashboardAdminService {
  /**
   * Gets the bay dashboard config currently displayed on the TV for an organization,
   * which is the most recently created non-deleted config.
   * @param user the user requesting the config
   * @param organization the organization the config belongs to
   * @returns the current config, or null if the organization has never saved one
   */
  static async getCurrentBayDashboardConfig(user: User, organization: Organization): Promise<BayDashboardConfig | null> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isHead)))
      throw new AccessDeniedException('Only heads and above can view the bay dashboard config');

    const config = await prisma.bay_Dashboard_Config.findFirst({
      where: { organizationId: organization.organizationId, dateDeleted: null },
      orderBy: { dateCreated: 'desc' },
      ...getBayDashboardConfigQueryArgs()
    });

    if (!config) return null;

    const rotations = await getRotationSecondsBySize(organization.organizationId);
    return bayDashboardConfigTransformer(config, rotations);
  }

  /**
   * Gets the rotation time for each widget size on an organization's bay dashboard
   * @param user the user requesting the rotation settings
   * @param organization the organization the rotation settings belong to
   * @returns the rotation time for each widget size
   * @throws AccessDeniedException if the user isn't a head
   */
  static async getBayDashboardRotations(user: User, organization: Organization): Promise<BayDashboardRotation[]> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isHead)))
      throw new AccessDeniedException('Only heads and above can view the bay dashboard rotation settings.');

    const rotations = await getRotationSecondsBySize(organization.organizationId);
    return Object.values(BayDashboardWidgetSize).map((size) => ({
      size,
      rotationSeconds: rotationSecondsFor(size, rotations)
    }));
  }

  /**
   * Lists the widget types that can be placed on a bay dashboard and the sizes each supports.
   * @param user the user requesting the widgets, must be a head or above
   * @param organization the organization the bay dashboard belongs to
   * @returns the available widgets
   */
  static async getAvailableWidgets(user: User, organization: Organization): Promise<AvailableBayDashboardWidgets> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isHead)))
      throw new AccessDeniedException('Only heads and above can view the available bay dashboard widgets');

    return {
      widgets: Object.values(Bay_Dashboard_Widget_Type)
        .filter((type) => widgetDetails[type].sizes.length > 0)
        // order the text field widget last in the admin view
        .sort(
          (a, b) => Number(a === Bay_Dashboard_Widget_Type.TEXT_FIELD) - Number(b === Bay_Dashboard_Widget_Type.TEXT_FIELD)
        )
        .map((type) => ({
          type: bayDashboardWidgetTypeTransformer(type),
          displayName: widgetDetails[type].displayName,
          sizes: widgetDetails[type].sizes.map(bayDashboardWidgetSizeTransformer)
        }))
    };
  }

  /**
   * Saves a new bay dashboard config, replacing what the TV is currently displaying for this organization.
   * The previous config is soft deleted rather than overwritten, so the admin GET route always has exactly one
   * active config to return and earlier configs stay around as history.
   * @param submitter the user saving the config, must be a head or above
   * @param organization the organization whose bay dashboard is being configured
   * @param slots the slots to display, each with an ordered list of widgets. Any position left out, or without widgets, is saved with its default widget
   * @returns the newly created config with its slots and widgets
   */
  static async saveBayDashboardConfig(
    submitter: User,
    organization: Organization,
    slots: BayDashboardSlotCreateArgs[]
  ): Promise<BayDashboardConfig> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isHead))) {
      throw new AccessDeniedException('Only heads and above can save the bay dashboard config');
    }

    // every slot must be a position the TV renders, at the size that position is laid out for
    for (const slot of slots) {
      const expectedSize = SLOT_SIZE_BY_POSITION[slot.position];
      if (!expectedSize) {
        throw new HttpException(400, `Slot position ${slot.position} is not part of the bay dashboard layout`);
      }
      if (slot.size !== expectedSize) {
        throw new HttpException(400, `Slot position ${slot.position} must be size ${expectedSize}`);
      }

      for (const widget of slot.widgets ?? []) {
        if (!Object.values(BayDashboardWidgetType).includes(widget.type)) {
          throw new HttpException(400, `Slot position ${slot.position}: ${widget.type} is not a valid widget type`);
        }

        if (!widgetDetails[widget.type].sizes.includes(slot.size)) {
          throw new HttpException(400, `Slot position ${slot.position}: ${widget.type} widgets can't be ${slot.size}`);
        }

        // only text field widgets carry text
        const text = widget.text?.trim();
        if (widget.type === BayDashboardWidgetType.TEXT_FIELD && !text) {
          throw new HttpException(400, `Slot position ${slot.position}: text field widgets must have text`);
        }
        const maxLength = TEXT_FIELD_MAX_LENGTH[slot.size] ?? 0;
        if (text && text.length > maxLength) {
          throw new HttpException(
            400,
            `Slot position ${slot.position}: text field widgets at ${slot.size} size can have at most ${maxLength} characters`
          );
        }
        if (widget.type !== BayDashboardWidgetType.TEXT_FIELD && widget.text) {
          throw new HttpException(400, `Slot position ${slot.position}: only text field widgets can have text`);
        }
      }

      // prevent duplicate widget types
      const widgetTypes = (slot.widgets ?? []).map((widget) => widget.type);
      if (new Set(widgetTypes).size !== widgetTypes.length) {
        throw new HttpException(400, `Slot position ${slot.position}: each widget type can only appear once`);
      }
    }

    // a config can only hold one slot per position
    const positions = slots.map((slot) => slot.position);
    if (new Set(positions).size !== positions.length) {
      throw new HttpException(400, 'Each slot must have a unique position');
    }

    // every position in the layout is always saved, so positions without widgets get the position's default
    const slotsToCreate = Object.keys(SLOT_SIZE_BY_POSITION).map((key) => {
      const position = Number(key);
      const submitted = slots.find((slot) => slot.position === position);
      return {
        position,
        size: SLOT_SIZE_BY_POSITION[position],
        widgets: submitted?.widgets?.length
          ? submitted.widgets.map((widget) => ({ type: widget.type, text: widget.text?.trim() }))
          : [{ type: DEFAULT_WIDGET_TYPE_BY_POSITION[position], text: undefined }]
      };
    });

    const rotations = await getRotationSecondsBySize(organization.organizationId);

    // soft delete existing bay dash config and create a new one with the provided slots and widgets
    const config = await prisma.$transaction(async (tx) => {
      await tx.bay_Dashboard_Config.updateMany({
        where: { organizationId: organization.organizationId, dateDeleted: null },
        data: { dateDeleted: new Date() }
      });

      return await tx.bay_Dashboard_Config.create({
        data: {
          organizationId: organization.organizationId,
          userCreatedId: submitter.userId,
          slots: {
            create: slotsToCreate.map((slot) => ({
              position: slot.position,
              size: slot.size,
              // one row per widget, with order set to its position in the stack
              widgets: {
                create: slot.widgets.map((widget, order) => ({ type: widget.type, order, text: widget.text }))
              }
            }))
          }
        },
        ...getBayDashboardConfigQueryArgs()
      });
    });

    return bayDashboardConfigTransformer(config, rotations);
  }

  /**
   * Creates a countdown to display on the bay dashboard.
   * @param submitter the user creating the countdown, must be a head or above
   * @param organization the organization the countdown belongs to
   * @param name the name of the countdown
   * @param startDate the date the countdown starts from
   * @param isPrimary whether this is the countdown shown in the large gauge, unsets any other primary countdown
   * @param endDate the date the countdown ends, if it has one
   * @returns the created countdown
   */
  static async createBayDashboardCountdown(
    submitter: User,
    organization: Organization,
    name: string,
    startDate: Date,
    isPrimary: boolean,
    endDate?: Date
  ): Promise<BayDashboardCountdown> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isHead))) {
      throw new AccessDeniedException('Only heads and above can create bay dashboard countdowns');
    }

    if (endDate && endDate <= startDate) {
      throw new HttpException(400, 'End date must be after start date');
    }

    const countdown = await prisma.$transaction(async (tx) => {
      // only one countdown per organization can be primary
      if (isPrimary) {
        await tx.bay_Dashboard_Countdown.updateMany({
          where: { organizationId: organization.organizationId, isPrimary: true, dateDeleted: null },
          data: { isPrimary: false }
        });
      }

      return tx.bay_Dashboard_Countdown.create({
        data: {
          name,
          startDate,
          endDate,
          isPrimary,
          organizationId: organization.organizationId,
          userCreatedId: submitter.userId
        },
        ...getBayDashboardCountdownQueryArgs()
      });
    });

    return bayDashboardCountdownTransformer(countdown);
  }

  /**
   * Soft deletes a bay dashboard countdown
   * @param user the user deleting the countdown, required to be a head or above
   * @param countdownId takes the id for the countdown being deleted
   * @param organization takes the organization it belongs to
   * @returns the deleted countdown
   */
  static async deleteBayDashboardCountdown(
    user: User,
    countdownId: string,
    organization: Organization
  ): Promise<BayDashboardCountdown> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isHead))) {
      throw new AccessDeniedException('Only heads and above are allowed to delete bay dashboard countdowns');
    }
    const countdown = await prisma.bay_Dashboard_Countdown.findUnique({
      where: { bayDashboardCountdownId: countdownId }
    });
    if (!countdown) {
      throw new NotFoundException('Bay Dashboard Countdown', countdownId);
    }
    if (countdown.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Bay Dashboard Countdown');
    }
    if (countdown.dateDeleted) {
      throw new DeletedException('Bay Dashboard Countdown', countdownId);
    }

    const deletedCountdown = await prisma.bay_Dashboard_Countdown.update({
      where: { bayDashboardCountdownId: countdownId },
      data: { dateDeleted: new Date(), userDeletedId: user.userId },
      ...getBayDashboardCountdownQueryArgs()
    });

    return bayDashboardCountdownTransformer(deletedCountdown);
  }

  /**
   * Edits a bay dashboard countdown
   * @param submitter the user editing the countdown, required to be a head or above
   * @param countdownId the id of the countdown being edited
   * @param organization the organization it belongs to
   * @param name the new name of the countdown
   * @param startDate the new start date of the countdown
   * @param isPrimary whether this is the countdown shown in the large gauge, unsets any other primary countdown
   * @param endDate the new end date of the countdown, cleared if not given
   * @returns the edited countdown
   */
  static async editBayDashboardCountdown(
    submitter: User,
    countdownId: string,
    organization: Organization,
    name: string,
    startDate: Date,
    isPrimary: boolean,
    endDate?: Date
  ): Promise<BayDashboardCountdown> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isHead))) {
      throw new AccessDeniedException('Only heads and above can edit bay dashboard countdowns');
    }

    const trimmedName = name.trim();
    if (endDate && endDate <= startDate) {
      throw new HttpException(400, 'End date must be after start date');
    }
    if (!trimmedName) {
      throw new HttpException(400, 'The name must be non-empty');
    }
    const countdown = await prisma.bay_Dashboard_Countdown.findUnique({
      where: { bayDashboardCountdownId: countdownId }
    });
    if (!countdown) {
      throw new NotFoundException('Bay Dashboard Countdown', countdownId);
    }
    if (countdown.dateDeleted) {
      throw new DeletedException('Bay Dashboard Countdown', countdownId);
    }
    if (countdown.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Bay Dashboard Countdown');
    }

    const updatedCountdown = await prisma.$transaction(async (tx) => {
      // only one countdown per organization can be primary
      if (isPrimary) {
        await tx.bay_Dashboard_Countdown.updateMany({
          where: {
            organizationId: organization.organizationId,
            isPrimary: true,
            dateDeleted: null,
            bayDashboardCountdownId: { not: countdownId }
          },
          data: { isPrimary: false }
        });
      }

      return tx.bay_Dashboard_Countdown.update({
        where: { bayDashboardCountdownId: countdownId },
        data: { name: trimmedName, startDate, endDate: endDate ?? null, isPrimary },
        ...getBayDashboardCountdownQueryArgs()
      });
    });

    return bayDashboardCountdownTransformer(updatedCountdown);
  }

  /**
   * Edits how long widgets of the given size stay on the bay dashboard before rotating
   * @param submitter the user editing the rotation, required to be a head or above
   * @param organization the organization the rotation belongs to
   * @param size the widget size whose rotation is being edited (SMALL, MEDIUM or LARGE)
   * @param rotationSeconds the new number of seconds between rotations
   * @returns the edited rotation
   * @throws AccessDeniedException if the submitter is not a head or above
   */
  static async editBayDashboardRotation(
    submitter: User,
    organization: Organization,
    size: BayDashboardWidgetSize,
    rotationSeconds: number
  ): Promise<BayDashboardRotation> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isHead))) {
      throw new AccessDeniedException('Only heads and above can edit bay dashboard rotation times');
    }

    const updatedRotation = await prisma.$transaction(async (tx) => {
      // soft-delete the active rotation
      await tx.bay_Dashboard_Rotation.updateMany({
        where: { organizationId: organization.organizationId, size, dateDeleted: null },
        data: { dateDeleted: new Date(), userDeletedId: submitter.userId }
      });

      return tx.bay_Dashboard_Rotation.create({
        data: { size, rotationSeconds, organizationId: organization.organizationId, userCreatedId: submitter.userId },
        ...getBayDashboardRotationQueryArgs()
      });
    });

    return bayDashboardRotationTransformer(updatedRotation);
  }
}
