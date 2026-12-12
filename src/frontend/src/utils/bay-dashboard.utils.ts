/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import {
  BayDashboardSlot,
  BayDashboardSlotCreateArgs,
  BayDashboardWeatherCondition,
  BayDashboardWidgetSize,
  BayDashboardWidgetType,
  DEFAULT_ROTATION_SECONDS,
  PublicBayDashboardWidget
} from 'shared';
import { AcUnit, Bedtime, Cloud, ElectricBoltOutlined, NightsStay, WbSunny } from '@mui/icons-material';
import { SvgIconProps } from '@mui/material';
import { PartlyCloudyDayIcon, RainyIcon } from '../pages/BayDashboardPage/components/WeatherIcons';

export interface BayDashboardWidgetProps {
  size: BayDashboardWidgetSize;
  widget: PublicBayDashboardWidget;
  // the organization's slug, for widgets that load their own data
  slug?: string;
}

export const bayDashboardWidgetDisplayNames: Record<BayDashboardWidgetType, string> = {
  [BayDashboardWidgetType.CALENDAR]: 'Calendar',
  [BayDashboardWidgetType.OVERDUE_WORK_PACKAGES]: 'Overdue Work Packages',
  [BayDashboardWidgetType.TEXT_FIELD]: 'Text Field',
  [BayDashboardWidgetType.TIER_LIST]: 'Tier List',
  [BayDashboardWidgetType.MBTA_TRACKER]: 'MBTA Tracker',
  [BayDashboardWidgetType.SLACK_APPRECIATIONS]: 'Appreciations',
  [BayDashboardWidgetType.SLACK_MENTIONS]: '@bay-dashboard'
};

// the icon the TV header displays for the weather conditions and accessibility text
export const weatherConditionIcons: Record<
  BayDashboardWeatherCondition,
  { Icon: React.ComponentType<SvgIconProps>; label: string }
> = {
  [BayDashboardWeatherCondition.SUNNY]: { Icon: WbSunny, label: 'Sunny' },
  [BayDashboardWeatherCondition.CLEAR_NIGHT]: { Icon: Bedtime, label: 'Clear night' },
  [BayDashboardWeatherCondition.PARTLY_CLOUDY]: { Icon: PartlyCloudyDayIcon, label: 'Partly cloudy' },
  [BayDashboardWeatherCondition.PARTLY_CLOUDY_NIGHT]: { Icon: NightsStay, label: 'Partly cloudy night' },
  [BayDashboardWeatherCondition.CLOUDY]: { Icon: Cloud, label: 'Cloudy' },
  [BayDashboardWeatherCondition.RAIN]: { Icon: RainyIcon, label: 'Rain' },
  [BayDashboardWeatherCondition.SNOW]: { Icon: AcUnit, label: 'Snow' },
  [BayDashboardWeatherCondition.THUNDERSTORM]: { Icon: ElectricBoltOutlined, label: 'Thunderstorm' }
};

// the TV's background, also used in the Admin Tools preview while loading
export const BAY_DASHBOARD_BACKGROUND = 'linear-gradient(to bottom, #000000 55%, #ef4244 140%)';

// order the size dropdowns appear in the Admin Tools widget selection
export const bayDashboardWidgetSizes = [
  BayDashboardWidgetSize.LARGE,
  BayDashboardWidgetSize.MEDIUM,
  BayDashboardWidgetSize.SMALL
];

const slotPositions: Record<BayDashboardWidgetSize, number> = {
  [BayDashboardWidgetSize.LARGE]: 0,
  [BayDashboardWidgetSize.MEDIUM]: 1,
  [BayDashboardWidgetSize.SMALL]: 2
};

export const WIDGET_WIDTH = 900;
export const widgetHeights: Record<BayDashboardWidgetSize, number> = {
  [BayDashboardWidgetSize.LARGE]: 900,
  [BayDashboardWidgetSize.MEDIUM]: 270,
  [BayDashboardWidgetSize.SMALL]: 170
};

const defaultSlot = (size: BayDashboardWidgetSize, type: BayDashboardWidgetType): BayDashboardSlot => ({
  bayDashboardSlotId: `default-${slotPositions[size]}`,
  size,
  position: slotPositions[size],
  rotationSeconds: DEFAULT_ROTATION_SECONDS,
  widgets: [{ bayDashboardWidgetId: `default-${slotPositions[size]}-0`, type, order: 0 }]
});

// A widget picked for a size in the Admin Tools.
// Only text field widgets carry text.
export interface BayDashboardWidgetChoice {
  type: BayDashboardWidgetType;
  text?: string;
}

// the widgets picked for each size in the Admin Tools, in stack order
export type BayDashboardWidgetSelection = Partial<Record<BayDashboardWidgetSize, BayDashboardWidgetChoice[]>>;

/**
 * Puts the widget picked for each size into that size's slot
 */
export const applyWidgetSelection = (
  slots: BayDashboardSlot[],
  selection: BayDashboardWidgetSelection
): BayDashboardSlot[] => {
  // unselecting leaves the size with an empty list, so a size only counts if it has a widget
  const untouchedSlots = slots.filter((slot) => !selection[slot.size]?.length);

  const selectedSlots: BayDashboardSlot[] = [];
  for (const size of bayDashboardWidgetSizes) {
    const choices = selection[size];
    if (!choices?.length) continue;

    const existingSlot = slots.find((slot) => slot.size === size);
    selectedSlots.push({
      bayDashboardSlotId: existingSlot?.bayDashboardSlotId ?? `preview-${size}`,
      size,
      position: slotPositions[size],
      rotationSeconds: existingSlot?.rotationSeconds ?? DEFAULT_ROTATION_SECONDS,
      widgets: choices.map((choice, index) => ({
        bayDashboardWidgetId: `preview-${size}-${index}`,
        type: choice.type,
        order: index,
        text: choice.text
      }))
    });
  }

  return [...untouchedSlots, ...selectedSlots].sort((a, b) => a.position - b.position);
};

/**
 * Widgets selected for a size in stack order.
 * First pick builds on preexisting selected widgets for this size.
 */
export const getWidgetChoices = (
  slots: BayDashboardSlot[],
  selection: BayDashboardWidgetSelection,
  size: BayDashboardWidgetSize
): BayDashboardWidgetChoice[] => {
  const choices = selection[size];
  if (choices !== undefined) return choices;

  const widgets = slots.find((slot) => slot.size === size)?.widgets ?? [];
  return [...widgets].sort((a, b) => a.order - b.order).map((widget) => ({ type: widget.type, text: widget.text }));
};

/**
 * The text a size's text field widget displays.
 * The text selected in the selection for that size,
 * otherwise the text the TV is showing for that size.
 */
export const getTextFieldText = (
  slots: BayDashboardSlot[],
  selection: BayDashboardWidgetSelection,
  size: BayDashboardWidgetSize
): string | undefined => {
  const choices = selection[size];
  if (choices?.length) return choices.find((choice) => choice.type === BayDashboardWidgetType.TEXT_FIELD)?.text;

  const widget = slots.find((slot) => slot.size === size)?.widgets[0];
  return widget?.type === BayDashboardWidgetType.TEXT_FIELD ? widget.text : undefined;
};

/**
 * The layout the bay dashboard falls back to when the organization has never saved a config.
 */
export const defaultBayDashboardSlots: BayDashboardSlot[] = [
  defaultSlot(BayDashboardWidgetSize.LARGE, BayDashboardWidgetType.CALENDAR),
  defaultSlot(BayDashboardWidgetSize.MEDIUM, BayDashboardWidgetType.OVERDUE_WORK_PACKAGES),
  defaultSlot(BayDashboardWidgetSize.SMALL, BayDashboardWidgetType.TEXT_FIELD)
];

/**
 * Converts slots into what the save endpoint takes, each slot with its widgets in stack order.
 */
export const toSlotCreateArgs = (slots: BayDashboardSlot[]): BayDashboardSlotCreateArgs[] =>
  slots.map(({ size, position, widgets }) => ({
    size,
    position,
    widgets: widgets.map((widget) => ({ type: widget.type, text: widget.text }))
  }));
