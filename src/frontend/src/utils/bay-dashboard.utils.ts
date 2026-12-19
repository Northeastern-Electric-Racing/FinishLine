/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import {
  BayDashboardSlot,
  BayDashboardSlotCreateArgs,
  BayDashboardWidgetSize,
  BayDashboardWidgetType,
  DEFAULT_ROTATION_SECONDS,
  PublicBayDashboardWidget
} from 'shared';

export interface BayDashboardWidgetProps {
  size: BayDashboardWidgetSize;
  widget: PublicBayDashboardWidget;
  // the organization's slug, for widgets that load their own data
  slug?: string;
}

// the widget stack index the public TV display is showing for each size, while rotating
export type ActiveWidgetIndexBySize = Partial<Record<BayDashboardWidgetSize, number>>;

export const bayDashboardWidgetDisplayNames: Record<BayDashboardWidgetType, string> = {
  [BayDashboardWidgetType.CALENDAR]: 'Calendar',
  [BayDashboardWidgetType.OVERDUE_WORK_PACKAGES]: 'Overdue Work Packages',
  [BayDashboardWidgetType.TEXT_FIELD]: 'Text Field',
  [BayDashboardWidgetType.TIER_LIST]: 'Tier List',
  [BayDashboardWidgetType.MBTA_TRACKER]: 'MBTA Tracker',
  [BayDashboardWidgetType.SLACK_APPRECIATIONS]: 'Appreciations',
  [BayDashboardWidgetType.SLACK_MENTIONS]: '@bay-dashboard'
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

// the widgets picked for each size in the Admin Tools, in stack order.
// A missing size is untouched and keeps its saved widgets; an empty list means every widget was unselected,
// so the size falls back to its default widget like any other empty size.
export type BayDashboardWidgetSelection = Partial<Record<BayDashboardWidgetSize, BayDashboardWidgetChoice[]>>;

/**
 * Puts the widgets picked for each size into that size's slot
 */
export const applyWidgetSelection = (
  slots: BayDashboardSlot[],
  selection: BayDashboardWidgetSelection
): BayDashboardSlot[] => {
  // [] means every widget was unselected, the empty slot shows the size's default widget
  const untouchedSlots = slots.filter((slot) => selection[slot.size] === undefined);

  const selectedSlots: BayDashboardSlot[] = [];
  for (const size of bayDashboardWidgetSizes) {
    const choices = selection[size];
    if (choices === undefined) continue;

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
 * The widgets a size actually shows: its own stack, or the size's default widget when the stack is empty.
 * A size is never left empty.
 */
export const withDefaultWidget = (
  size: BayDashboardWidgetSize,
  choices: BayDashboardWidgetChoice[]
): BayDashboardWidgetChoice[] => {
  if (choices.length) return choices;
  const defaultWidgets = defaultBayDashboardSlots.find((slot) => slot.size === size)?.widgets ?? [];
  return defaultWidgets.map((widget) => ({ type: widget.type }));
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
  if (choices !== undefined) return choices.find((choice) => choice.type === BayDashboardWidgetType.TEXT_FIELD)?.text;

  return slots
    .find((slot) => slot.size === size)
    ?.widgets.find((widget) => widget.type === BayDashboardWidgetType.TEXT_FIELD)?.text;
};

/**
 * The default widget for each size. The bay dashboard shows the whole layout when the organization has never
 * saved a config, and a size's default whenever that size has no widgets.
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
