/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import {
  addWeeksToDate,
  BaseDateMarker,
  BaseProject,
  BaseUser,
  BaseWbsElement,
  DesignReviewMarker,
  EventStatus,
  GanttProjectTask,
  GanttWorkPackage,
  isWorkPackage,
  ProjectGanttItem,
  RetrospectiveProject,
  TaskPriority,
  TaskStatus,
  TeamPreview,
  validateWBS,
  WbsElementStatus,
  WbsNumber,
  wbsPipe,
  WorkPackageStage
} from 'shared';
import { fullNamePipe, projectWbsPipe } from './pipes';
import dayjs from 'dayjs';
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  eachWeekOfInterval,
  eachYearOfInterval,
  format,
  Interval,
  isSameDay,
  startOfDay,
  startOfISOWeek,
  startOfMonth,
  startOfYear
} from 'date-fns';
import { deepOrange, green, grey, indigo, orange, pink } from '@mui/material/colors';
import { ReactNode, useEffect, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Typography, useTheme } from '@mui/material';
import { routes } from './routes';
import { useHistory } from 'react-router-dom';
import { useQuery } from '../hooks/utils.hooks';

export const NO_TEAM = 'No Team';

// Gantt-specific task type for local state management (before API calls)
export interface GanttTaskCreate {
  id?: string; // actual task ID for existing tasks (when editing)
  taskId: string; // temporary ID for local tracking
  wbsNum: WbsNumber;
  title: string;
  notes: string;
  startDate?: Date;
  deadline?: Date;
  priority: TaskPriority;
  status: TaskStatus;
  assigneeIds: string[]; // Just the IDs, not full user objects
}

// Placeholder width of the chart's visible area, until the container width is measured live
export const GANTT_CHART_VIEWPORT_WIDTH_PX = 1300;

// Narrowest an element is drawn in any window, so short elements stay visible and clickable
export const GANTT_MIN_ELEMENT_PX = 32;

export enum GanttTimeUnit {
  Day = 'DAY',
  Week = 'WEEK',
  Month = 'MONTH',
  Year = 'YEAR'
}

export enum GanttTimeWindow {
  Week = 'WEEK',
  Month = 'MONTH',
  HalfYear = 'HALF_YEAR',
  Year = 'YEAR'
}

export interface GanttTimeWindowConfig {
  label: string;
  visibleSpan: { unit: GanttTimeUnit; amount: number };
  columnUnit: GanttTimeUnit; // bottom header row, highlighted unit, and grid lines
  headerGroupUnit: GanttTimeUnit; // top header row labels
  showTasks: boolean;
  columnLabelIsRange?: boolean; // label each column with the days it covers instead of the day it starts on
}

export const GANTT_TIME_WINDOWS: Record<GanttTimeWindow, GanttTimeWindowConfig> = {
  [GanttTimeWindow.Week]: {
    label: 'Week',
    visibleSpan: { unit: GanttTimeUnit.Week, amount: 2 },
    columnUnit: GanttTimeUnit.Day,
    headerGroupUnit: GanttTimeUnit.Month,
    showTasks: true
  },
  [GanttTimeWindow.Month]: {
    label: 'Month',
    visibleSpan: { unit: GanttTimeUnit.Month, amount: 2 },
    columnUnit: GanttTimeUnit.Week,
    headerGroupUnit: GanttTimeUnit.Month,
    showTasks: true,
    // week columns are wide enough here for a range, but not in Half Year
    columnLabelIsRange: true
  },
  [GanttTimeWindow.HalfYear]: {
    label: 'Half Year',
    visibleSpan: { unit: GanttTimeUnit.Month, amount: 8 },
    columnUnit: GanttTimeUnit.Week,
    headerGroupUnit: GanttTimeUnit.Month,
    showTasks: true
  },
  [GanttTimeWindow.Year]: {
    label: 'Year',
    visibleSpan: { unit: GanttTimeUnit.Month, amount: 18 },
    columnUnit: GanttTimeUnit.Month,
    headerGroupUnit: GanttTimeUnit.Year,
    showTasks: false
  }
};

export const DEFAULT_GANTT_TIME_WINDOW = GanttTimeWindow.Month;

interface GanttTimeUnitOps {
  startOf: (date: Date) => Date; // start of the unit that the date falls in
  add: (date: Date, amount: number) => Date;
  eachInInterval: (interval: Interval) => Date[]; // start of every unit in the interval
  nominalDays: number; // typical length, used to size the visible span
  columnLabel: string; // date-fns format for a header cell when this unit is the column unit
  groupLabel: string; // date-fns format for the top header row when this unit is the group unit
}

const GANTT_TIME_UNIT_OPS: Record<GanttTimeUnit, GanttTimeUnitOps> = {
  [GanttTimeUnit.Day]: {
    startOf: startOfDay,
    add: addDays,
    eachInInterval: (interval) => eachDayOfInterval(interval),
    nominalDays: 1,
    columnLabel: 'd',
    groupLabel: 'MMM d'
  },
  [GanttTimeUnit.Week]: {
    startOf: startOfISOWeek,
    add: addWeeks,
    eachInInterval: (interval) => eachWeekOfInterval(interval, { weekStartsOn: 1 }),
    nominalDays: 7,
    columnLabel: 'd', // day of the month the week starts on
    groupLabel: 'MMM d'
  },
  [GanttTimeUnit.Month]: {
    startOf: startOfMonth,
    add: addMonths,
    eachInInterval: (interval) => eachMonthOfInterval(interval),
    nominalDays: 365.25 / 12,
    columnLabel: 'MMM',
    groupLabel: 'MMM y'
  },
  [GanttTimeUnit.Year]: {
    startOf: startOfYear,
    add: addYears,
    eachInInterval: (interval) => eachYearOfInterval(interval),
    nominalDays: 365.25,
    columnLabel: 'y',
    groupLabel: 'y'
  }
};

// Edits snap to whole weeks in every window, since work package durations are stored in weeks
export const GANTT_EDIT_SNAP_DAYS = 7;

/**
 * Returns the start date of every column between start and end, inclusive.
 * The first column is the one containing start, even if start falls partway through it.
 */
export const getColumns = (start: Date, end: Date, unit: GanttTimeUnit): Date[] => {
  const ops = GANTT_TIME_UNIT_OPS[unit];
  return ops.eachInInterval({ start: ops.startOf(start), end });
};

/**
 * Returns true if the given date falls in the same column as today (today's day, week, month, or year)
 */
export const isCurrentColumn = (date: Date, unit: GanttTimeUnit, today: Date = new Date()): boolean => {
  const { startOf } = GANTT_TIME_UNIT_OPS[unit];
  return isSameDay(startOf(date), startOf(today));
};

/**
 * Returns the start of whichever column boundary is closest to the given date, used to snap dragged elements
 */
export const snapToColumn = (date: Date, unit: GanttTimeUnit): Date => {
  const { startOf, add } = GANTT_TIME_UNIT_OPS[unit];
  const columnStart = startOf(date);
  const nextColumnStart = add(columnStart, 1);
  return date.getTime() - columnStart.getTime() < nextColumnStart.getTime() - date.getTime() ? columnStart : nextColumnStart;
};

/**
 * Returns the width of the column starting at columnStart, in pixels (month and year columns vary in length)
 */
export const getColumnWidthPx = (columnStart: Date, unit: GanttTimeUnit, pixelsPerDay: number) =>
  differenceInCalendarDays(GANTT_TIME_UNIT_OPS[unit].add(columnStart, 1), columnStart) * pixelsPerDay;

/**
 * Returns how many pixels one day takes up in the given window, so that its visible span fills the viewport
 */
export const getPixelsPerDay = (timeWindow: GanttTimeWindow, viewportWidthPx: number = GANTT_CHART_VIEWPORT_WIDTH_PX) => {
  const { visibleSpan } = GANTT_TIME_WINDOWS[timeWindow];
  return viewportWidthPx / (visibleSpan.amount * GANTT_TIME_UNIT_OPS[visibleSpan.unit].nominalDays);
};

/**
 * Returns the horizontal position of a date, in pixels from the start of the chart
 */
export const getDateOffsetPx = (date: Date, chartStart: Date, pixelsPerDay: number) =>
  differenceInCalendarDays(date, chartStart) * pixelsPerDay;

/**
 * Returns the date an element's bar stops at, which is the day after its end when the end day itself is covered
 */
export const getDrawnEnd = (element: { end: Date; endIsInclusive?: boolean }) =>
  element.endIsInclusive ? addDays(element.end, 1) : element.end;

/**
 * Returns the width of an element in pixels, never less than the minimum element width
 */
export const getElementWidthPx = (start: Date, end: Date, pixelsPerDay: number) =>
  Math.max(differenceInCalendarDays(end, start) * pixelsPerDay, GANTT_MIN_ELEMENT_PX);

/**
 * Everything the chart needs to turn dates into pixels for the active window
 */
export interface GanttScale {
  timeWindow: GanttTimeWindow;
  start: Date; // start of the first column
  end: Date; // end of the last column (exclusive)
  columnUnit: GanttTimeUnit;
  headerGroupUnit: GanttTimeUnit;
  columns: Date[];
  pixelsPerDay: number;
  widthPx: number;
}

/**
 * Builds the scale for a chart showing elements between dataStart and dataEnd.
 * Pads one visible span on each side so there is always a full screen to scroll past the data,
 * and lines the edges up with column boundaries.
 */
export const getGanttScale = (
  dataStart: Date,
  dataEnd: Date,
  timeWindow: GanttTimeWindow,
  viewportWidthPx: number = GANTT_CHART_VIEWPORT_WIDTH_PX
): GanttScale => {
  const { visibleSpan, columnUnit, headerGroupUnit } = GANTT_TIME_WINDOWS[timeWindow];
  const columnOps = GANTT_TIME_UNIT_OPS[columnUnit];
  const spanOps = GANTT_TIME_UNIT_OPS[visibleSpan.unit];

  const start = columnOps.startOf(spanOps.add(dataStart, -visibleSpan.amount));
  const end = columnOps.add(columnOps.startOf(spanOps.add(dataEnd, visibleSpan.amount)), 1);
  const pixelsPerDay = getPixelsPerDay(timeWindow, viewportWidthPx);

  return {
    timeWindow,
    start,
    end,
    columnUnit,
    headerGroupUnit,
    columns: getColumns(start, addDays(end, -1), columnUnit),
    pixelsPerDay,
    widthPx: differenceInCalendarDays(end, start) * pixelsPerDay
  };
};

/**
 * Returns where an element sits on the chart, in pixels, with the window's minimum width applied
 * and anything outside the chart clipped off
 */
export const getElementPositionPx = (start: Date, end: Date, scale: GanttScale): { left: number; width: number } => {
  const rawLeft = getDateOffsetPx(start, scale.start, scale.pixelsPerDay);
  const rawRight = rawLeft + getElementWidthPx(start, end, scale.pixelsPerDay);
  const left = Math.min(Math.max(rawLeft, 0), scale.widthPx);
  const right = Math.min(Math.max(rawRight, 0), scale.widthPx);
  return { left, width: right - left };
};

/**
 * The pieces of a retrospective box's bottom edge, measured from the box's left edge: everywhere along the box that
 * the element's current bar isn't directly underneath. Where the bar is, the bar itself closes the box
 */
export const getRetroBoxBottomEdges = (
  box: { left: number; width: number },
  bar: { left: number; width: number }
): { left: number; width: number }[] => {
  const boxRight = box.left + box.width;
  const barRight = bar.left + bar.width;
  const edges: { left: number; width: number }[] = [];

  // before the bar starts
  const beforeEnd = Math.min(boxRight, bar.left);
  if (beforeEnd > box.left) edges.push({ left: 0, width: beforeEnd - box.left });

  // after the bar ends
  const afterStart = Math.max(box.left, barRight);
  if (boxRight > afterStart) edges.push({ left: afterStart - box.left, width: boxRight - afterStart });

  return edges;
};

/**
 * The SVG path for a retrospective box's outline: the top and both sides, plus the bottom edges from
 * getRetroBoxBottomEdges. Every corner where two drawn lines meet is rounded; a side with no bottom edge under it stops
 * square, on top of the bar. Every bottom edge starts at the box's left corner or ends at its right one, so the outline
 * is always one continuous line
 */
export const getRetroBoxOutlinePath = (
  width: number,
  height: number,
  bottomEdges: { left: number; width: number }[],
  radius: number
): string => {
  const r = Math.min(radius, width / 2, height / 2);
  const leftEdge = bottomEdges.find((edge) => edge.left === 0);
  // check for equality within half a pixel rather than exactly equal to account for rounding mismatch
  const rightEdge = bottomEdges.find((edge) => Math.abs(edge.left + edge.width - width) < 0.5);
  // a bottom corner is only as round as the edge leading into it is long
  const leftR = leftEdge ? Math.min(r, leftEdge.width) : 0;
  const rightR = rightEdge ? Math.min(r, rightEdge.width) : 0;
  const isClosed = !!leftEdge && leftEdge === rightEdge;

  const path: string[] = [];
  // up the left side, starting from the end of the left bottom edge if there is one
  if (leftEdge) {
    path.push(`M ${isClosed ? width - rightR : leftEdge.width} ${height}`);
    path.push(`L ${leftR} ${height}`, `A ${leftR} ${leftR} 0 0 1 0 ${height - leftR}`);
  } else {
    path.push(`M 0 ${height}`);
  }
  // across the top
  path.push(`L 0 ${r}`, `A ${r} ${r} 0 0 1 ${r} 0`, `L ${width - r} 0`, `A ${r} ${r} 0 0 1 ${width} ${r}`);
  // down the right side, finishing along the right bottom edge if there is one
  if (rightEdge) {
    path.push(`L ${width} ${height - rightR}`, `A ${rightR} ${rightR} 0 0 1 ${width - rightR} ${height}`);
    if (!isClosed) path.push(`L ${rightEdge.left} ${height}`);
  } else {
    path.push(`L ${width} ${height}`);
  }
  return path.join(' ');
};

/**
 * Returns the span of time covered by a group in the top header row, clipped to the chart
 */
export const getHeaderGroups = (scale: GanttScale): { start: Date; widthPx: number }[] =>
  getColumns(scale.start, addDays(scale.end, -1), scale.headerGroupUnit).map((groupStart) => {
    const start = groupStart < scale.start ? scale.start : groupStart;
    const nextGroupStart = GANTT_TIME_UNIT_OPS[scale.headerGroupUnit].add(groupStart, 1);
    const end = nextGroupStart > scale.end ? scale.end : nextGroupStart;
    return { start, widthPx: differenceInCalendarDays(end, start) * scale.pixelsPerDay };
  });

export const formatColumnLabel = (columnStart: Date, unit: GanttTimeUnit, asRange = false) => {
  const { columnLabel, add } = GANTT_TIME_UNIT_OPS[unit];
  if (!asRange) return format(columnStart, columnLabel);
  const lastDay = addDays(add(columnStart, 1), -1);
  return `${format(columnStart, columnLabel)}–${format(lastDay, columnLabel)}`;
};

export const formatGroupLabel = (groupStart: Date, unit: GanttTimeUnit) =>
  format(groupStart, GANTT_TIME_UNIT_OPS[unit].groupLabel);

// date marker labels are cut off with an ellipsis past this width (about 25 characters)
export const GANTT_MARKER_LABEL_MAX_WIDTH_PX = 200;
// space between a marker line and its label
export const GANTT_MARKER_LABEL_GAP_PX = 4;
// height of one row of marker labels
export const GANTT_MARKER_LABEL_ROW_HEIGHT_PX = 20;
// rough width of one bold caption character, used to guess how wide a label is without measuring it
const MARKER_LABEL_CHAR_WIDTH_PX = 7.5;
// left and right padding inside a label
const MARKER_LABEL_PADDING_PX = 8;

/**
 * A vertical line on the chart for one day's date markers, with where its labels go
 */
export interface GanttDateMarkerLine {
  dayTime: number; // start of the marker's day, in ms
  offsetPx: number; // center of the day, in pixels from the start of the chart
  markers: BaseDateMarker[]; // every marker on this day; their labels stack
  labelOnLeft: boolean; // true near the end of the chart, so labels don't run past the last column
  row: number; // first label row this line's labels use, so they don't overlap nearby lines' labels
}

/**
 * Returns a guess of how wide a marker's label is, in pixels, from the length of its name
 */
export const estimateMarkerLabelWidthPx = (name: string) =>
  Math.min(name.length * MARKER_LABEL_CHAR_WIDTH_PX + MARKER_LABEL_PADDING_PX, GANTT_MARKER_LABEL_MAX_WIDTH_PX);

/**
 * Lays out the date markers on the chart: one line per day, labels flipped to the left near the end of the chart,
 * and each line's labels pushed down to the first rows that don't overlap the labels of lines before it
 */
export const getDateMarkerLines = (dateMarkers: BaseDateMarker[], scale: GanttScale): GanttDateMarkerLine[] => {
  const markersByDay = new Map<number, BaseDateMarker[]>();
  dateMarkers.forEach((marker) => {
    const day = startOfDay(marker.date);
    if (day < scale.start || day >= scale.end) return;
    markersByDay.set(day.getTime(), [...(markersByDay.get(day.getTime()) ?? []), marker]);
  });

  // the horizontal span and rows each placed line's labels take up
  const placed: { left: number; right: number; firstRow: number; lastRow: number }[] = [];

  return [...markersByDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([dayTime, markers]) => {
      // centered on the day, like the today line
      const offsetPx = getDateOffsetPx(new Date(dayTime), scale.start, scale.pixelsPerDay) + scale.pixelsPerDay / 2;
      const labelOnLeft = scale.widthPx - offsetPx < GANTT_MARKER_LABEL_MAX_WIDTH_PX + GANTT_MARKER_LABEL_GAP_PX;
      const labelWidth = Math.max(...markers.map((marker) => estimateMarkerLabelWidthPx(marker.name)));
      const left = labelOnLeft ? offsetPx - GANTT_MARKER_LABEL_GAP_PX - labelWidth : offsetPx + GANTT_MARKER_LABEL_GAP_PX;
      const right = left + labelWidth;

      // lowest row where all of this line's stacked labels fit without touching an earlier line's labels
      let row = 0;
      const overlapsPlaced = (firstRow: number) =>
        placed.some(
          (other) =>
            left < other.right + GANTT_MARKER_LABEL_GAP_PX &&
            other.left < right + GANTT_MARKER_LABEL_GAP_PX &&
            firstRow <= other.lastRow &&
            other.firstRow <= firstRow + markers.length - 1
        );
      while (overlapsPlaced(row)) row++;

      placed.push({ left, right, firstRow: row, lastRow: row + markers.length - 1 });
      return { dayTime, offsetPx, markers, labelOnLeft, row };
    });
};

/**
 * Returns the earliest start and latest end of the given elements, or today for both if there are none
 */
export const getGanttDateBounds = (elements: { startDate: Date; endDate: Date }[]): { start: Date; end: Date } => {
  if (elements.length === 0) {
    const today = startOfDay(new Date());
    return { start: today, end: today };
  }
  return elements.reduce(
    (bounds, element) => ({
      start: element.startDate < bounds.start ? element.startDate : bounds.start,
      end: element.endDate > bounds.end ? element.endDate : bounds.end
    }),
    { start: elements[0].startDate, end: elements[0].endDate }
  );
};

/**
 * The dates each task's bar covers, so the chart's range can include them. A deadline is the last day the bar covers.
 * Tasks with no deadline are drawn at their project's end, which the work packages already reach, so they're left out
 */
export const getTaskDateRanges = (tasks: GanttProjectTask[]): { startDate: Date; endDate: Date }[] =>
  tasks.flatMap((task) =>
    task.deadline ? [{ startDate: task.startDate ?? task.deadline, endDate: addDays(task.deadline, 1) }] : []
  );

export interface GanttCollection<E, T> {
  id: string;
  tasks: GanttTask<T>[];
  element: E;
  title: string;
}

export interface GanttEvent {
  date: Date;
  color: string;
  onClick: () => void;
  name: string;
}

export interface GanttToolTipProps {
  upperRightDisplay: ReactNode;
  lowerRightDisplay: ReactNode;
}

interface GanttRetroProps {
  comparativeStart?: Date;
  comparativeEnd?: Date;
}

interface GanttTaskStyles {
  color?: string;
  backgroundColor?: string;
  backgroundSelectedColor?: string;
}

export interface OnMouseOverOptions {
  start?: Date;
  end?: Date;
  name: string;
  tooltip?: GanttToolTipProps;
  styles?: GanttTaskStyles;
}

interface GanttTaskData<T> {
  id: string;
  element: T;

  name: string;
  start: Date;
  end: Date;
  endIsInclusive?: boolean; // end is the last day covered (task deadlines) rather than the day after
  blocking: GanttTaskData<T>[];
  children: GanttTaskData<T>[];
  events: GanttEvent[];
  overlays: GanttTaskData<T>[];

  // Optional Values
  styles?: GanttTaskStyles;
  tooltip?: GanttToolTipProps;
  retro?: GanttRetroProps;
  onClick?: () => void;
  root?: boolean;
}

export type Date_Event = { id: string; start: Date; end: Date; title: string };

export type GanttChange<T> = { id: string; element: T } & (
  | { type: 'change-end-date'; originalEnd: Date; newEnd: Date }
  | { type: 'shift-by-days'; days: number }
  | { type: 'create-task' }
  | { type: 'create-sub-task' }
);

export type RequestEventChange<T> = {
  changeId: string;
  element: T;
  prevStart?: Date;
  prevEnd?: Date;
  newStart: Date;
  newEnd: Date;
  type: 'create-task' | 'edit-task';
};

/** What a gantt chart reads to place a project's bar */
interface GanttProjectSpan {
  startDate?: Date;
  endDate?: Date;
  workPackages: { startDate: Date; endDate: Date }[];
  tasks: { startDate?: Date; deadline?: Date }[];
}

export const getProjectStartDate = (project: GanttProjectSpan): Date => {
  const candidates: Date[] = [
    ...project.workPackages.map((wp) => wp.startDate),
    ...project.tasks.map((t) => t.startDate).filter((d): d is Date => !!d)
  ];
  if (candidates.length === 0) return project.startDate ?? new Date();
  return new Date(Math.min(...candidates.map((d) => d.valueOf())));
};

export const getProjectEndDate = (project: GanttProjectSpan): Date => {
  const candidates: Date[] = [
    ...project.workPackages.map((wp) => wp.endDate),
    ...project.tasks.map((t) => t.deadline).filter((d): d is Date => !!d)
  ];
  if (candidates.length === 0) return project.endDate ?? new Date();
  return new Date(Math.max(...candidates.map((d) => d.valueOf())));
};

export const transformDesignReviewEventToGanttEvent = (event: DesignReviewMarker): GanttEvent => {
  return {
    date: event.dateScheduled,
    color: ganttDesignReviewEventStatusColorPipe(event.status),
    onClick: () => window.open(`${routes.CALENDAR}/${event.eventId}`, '_blank'),
    name: event.wbsName
  };
};

// the charts deep copy projects through JSON, which turns dates into strings. These only turn them back: the dates
// are already local, so running the API transformers again would shift them by the timezone offset
const reviveDate = (date: Date) => new Date(date);
const reviveOptionalDate = (date?: Date) => (date ? new Date(date) : undefined);

const reviveGanttProjectTask = (task: GanttProjectTask): GanttProjectTask => ({
  ...task,
  startDate: reviveOptionalDate(task.startDate),
  deadline: reviveOptionalDate(task.deadline)
});

const reviveGanttWorkPackage = <T extends GanttWorkPackage>(workPackage: T): T => ({
  ...workPackage,
  startDate: reviveDate(workPackage.startDate),
  endDate: reviveDate(workPackage.endDate),
  events: workPackage.events.map((event) => ({ ...event, dateScheduled: reviveDate(event.dateScheduled) }))
});

export const reviveProjectGanttItem = (project: ProjectGanttItem): ProjectGanttItem => ({
  ...project,
  startDate: reviveOptionalDate(project.startDate),
  endDate: reviveOptionalDate(project.endDate),
  workPackages: project.workPackages.map(reviveGanttWorkPackage),
  tasks: project.tasks.map(reviveGanttProjectTask)
});

export const reviveRetrospectiveProject = (project: RetrospectiveProject): RetrospectiveProject => ({
  ...project,
  startDate: reviveOptionalDate(project.startDate),
  endDate: reviveOptionalDate(project.endDate),
  workPackages: project.workPackages.map((workPackage) => ({
    ...reviveGanttWorkPackage(workPackage),
    originalStartDate: reviveDate(workPackage.originalStartDate)
  })),
  tasks: project.tasks.map(reviveGanttProjectTask)
});

/**
 * Applies a change to every work package that depends on the initial work package, directly or down a chain of
 * blockers, in whichever project it's in
 * @param initialWorkPackage The work package that moved
 * @param workPackagesByWbs Every work package on the chart, by wbs number; the dependents found here are changed in place
 * @param changeToApply The change to apply to each dependent
 * @returns The wbs numbers of the work packages that were moved
 */
const applyChangesToBlockedBy = (
  initialWorkPackage: GanttWorkPackage,
  workPackagesByWbs: Map<string, GanttWorkPackage>,
  changeToApply: GanttChange<BaseWbsElement | GanttProjectTask>
): Set<string> => {
  const updatedBlockingWbsNums = new Set<string>();

  const blockingUpdateQueue: string[] = initialWorkPackage.blocking.map(wbsPipe);
  while (blockingUpdateQueue.length > 0) {
    const currWbsNum = blockingUpdateQueue.pop(); // get the next blocking and remove it from the queue

    if (!currWbsNum) break; // this is more of a type check for pop becuase the while loop prevents this from not existing
    if (updatedBlockingWbsNums.has(currWbsNum)) continue; // if we've already seen it we skip it

    const currWbs = workPackagesByWbs.get(currWbsNum);

    if (currWbs?.wbsElementId === initialWorkPackage.wbsElementId) throw new Error('Circular dependency detected');

    // a dependent that isn't on the chart, like one in a complete project, can't be moved here
    if (!currWbs) continue;

    updatedBlockingWbsNums.add(currWbsNum);

    if (changeToApply.type === 'change-end-date') {
      const timelineImpact = changeToApply.newEnd.getTime() - changeToApply.originalEnd.getTime();
      currWbs.startDate = new Date(currWbs.startDate.getTime() + timelineImpact);
      currWbs.endDate = new Date(currWbs.endDate.getTime() + timelineImpact);
    } else if (changeToApply.type === 'shift-by-days') {
      const newStartDate = dayjs(currWbs.startDate).add(changeToApply.days, 'day').toDate();
      currWbs.startDate = newStartDate;
      currWbs.endDate = dayjs(currWbs.endDate).add(changeToApply.days, 'day').toDate();
    }

    // get all the blockings of the current wbs and add them to the queue to update
    const newBlocking: string[] = currWbs.blocking.map(wbsPipe);
    blockingUpdateQueue.push(...newBlocking);
  }

  return updatedBlockingWbsNums;
};

/**
 * Applies the gantt changes to the wbs element and all of its children, and to the work packages that depend on it in
 * the other projects passed in
 * @param ganttChanges The gantt changes to apply
 * @param wbsElement The wbs element to apply the changes to
 * @param parentProject The parent project of the wbs element, itself if it is a project
 * @param otherProjects The other projects on the chart, whose work packages can depend on a work package in this one
 * @returns copies of the changed project and element, and of every other project whose work packages moved with it
 */
export const applyChangesToWBSElement = (
  ganttChanges: GanttChange<BaseWbsElement | GanttProjectTask>[],
  wbsElement: BaseWbsElement | GanttProjectTask,
  parentProject: ProjectGanttItem,
  otherProjects: ProjectGanttItem[] = []
): {
  updatedProject: ProjectGanttItem;
  updatedElement: BaseWbsElement | GanttProjectTask;
  otherUpdatedProjects: ProjectGanttItem[];
} => {
  const updatedElement = { ...wbsElement };
  const copiedProject = reviveProjectGanttItem(JSON.parse(JSON.stringify(parentProject)));

  // Check if it's a Task
  if ((updatedElement as GanttProjectTask).taskId !== undefined) {
    const task = updatedElement as GanttProjectTask;
    for (const change of ganttChanges) {
      if ((change.element as GanttProjectTask).taskId === task.taskId) {
        // Apply changes to the task
        if (change.type === 'shift-by-days') {
          // For tasks, we shift the deadline by the specified number of days
          task.deadline = task.deadline ? dayjs(task.deadline).add(change.days, 'day').toDate() : new Date();
          task.startDate = task.startDate ? dayjs(task.startDate).add(change.days, 'day').toDate() : undefined;
        } else if (change.type === 'change-end-date') {
          if (!task.startDate) {
            task.startDate = task.deadline;
          }
          task.deadline = change.newEnd;
        }

        // Update the task in the project's tasks array
        copiedProject.tasks = copiedProject.tasks.map((projectTask) =>
          projectTask.taskId === task.taskId ? task : projectTask
        );
      }
    }

    return { updatedProject: copiedProject, updatedElement: task, otherUpdatedProjects: [] };
  }

  if ((updatedElement as BaseWbsElement).wbsNum !== undefined && isWorkPackage(updatedElement as BaseWbsElement)) {
    // If its a work package were gonna loop through and see if we need to apply changes
    const workPackage = reviveGanttWorkPackage(JSON.parse(JSON.stringify(updatedElement)) as GanttWorkPackage);

    // copies of the other projects, so work packages there that depend on this one can move with it
    const otherCopiedProjects = otherProjects
      .filter((project) => project.id !== parentProject.id)
      .map((project) => reviveProjectGanttItem(JSON.parse(JSON.stringify(project))));
    const workPackagesByWbs = new Map<string, GanttWorkPackage>(
      [...copiedProject.workPackages, ...otherCopiedProjects.flatMap((project) => project.workPackages)].map(
        (wp) => [wbsPipe(wp.wbsNum), wp] as [string, GanttWorkPackage]
      )
    );
    const movedWbsNums = new Set<string>();

    for (const change of ganttChanges) {
      if (wbsPipe(change.element.wbsNum) === wbsPipe(wbsElement.wbsNum)) {
        // If the change is for this work package then were gonna apply it
        if (change.type === 'create-sub-task') {
          break; // We dont want to apply the changes to a new work package because the changes get tracked already when the user edit the created work package
        } else if (change.type === 'change-end-date') {
          workPackage.endDate = change.newEnd;
        } else if (change.type === 'shift-by-days') {
          workPackage.startDate = dayjs(workPackage.startDate).add(change.days, 'day').toDate();
          workPackage.endDate = dayjs(workPackage.endDate).add(change.days, 'day').toDate();
        }

        // Apply the changes to all of the work packages that depend on this one, in any project
        applyChangesToBlockedBy(workPackage, workPackagesByWbs, change).forEach((wbs) => movedWbsNums.add(wbs));
        copiedProject.workPackages = copiedProject.workPackages.map((projectWorkPackage) =>
          projectWorkPackage.id === workPackage.id ? workPackage : projectWorkPackage
        );
      }
    }

    const otherUpdatedProjects = otherCopiedProjects.filter((project) =>
      project.workPackages.some((wp) => movedWbsNums.has(wbsPipe(wp.wbsNum)))
    );

    return { updatedProject: copiedProject, updatedElement: workPackage, otherUpdatedProjects };
  }

  return { updatedProject: copiedProject, updatedElement, otherUpdatedProjects: [] };
};

export interface GanttFilters {
  showCars: number[];
  showTeamTypes: string[];
  showTeams: string[];
  showOnlyOverdue?: boolean;
  hideTasks?: boolean;
}

export interface GanttTask<T> extends GanttTaskData<T> {}

/**
 * Non mutating function that filters the projects based on the gantt filters and search text
 * @param projects The projects to filter
 * @param ganttFilters The filters to apply
 * @param searchText The search text to apply
 * @param team The team the projects are on
 */
export const filterGanttProjects = <T extends BaseProject & GanttProjectSpan>(
  projects: T[],
  ganttFilters: GanttFilters,
  searchText: string,
  team: TeamPreview,
  reviver: (project: T) => T
) => {
  let deepCopy: T[] = JSON.parse(JSON.stringify(projects)).map(reviver);

  // Show only projects on this team
  deepCopy = deepCopy.filter((project) => project.teams.some((projectTeam) => projectTeam.teamId === team.teamId));

  // inclusive filters
  if (ganttFilters.showCars.length > 0)
    deepCopy = deepCopy.filter((project) => ganttFilters.showCars.some((car) => project.wbsNum.carNumber === car));

  if (ganttFilters.showTeamTypes.length > 0)
    deepCopy = ganttFilters.showTeamTypes.some((teamType) => team.teamType && team.teamType.name === teamType)
      ? deepCopy
      : [];

  if (ganttFilters.showTeams.length > 0)
    deepCopy = ganttFilters.showTeams.some((teamName) => teamName === team.teamName) ? deepCopy : [];

  // complete projects aren't sent to the charts at all

  if (ganttFilters.showOnlyOverdue) {
    deepCopy = deepCopy.filter((project) => getProjectEndDate(project) < new Date());
  }

  // apply the search
  deepCopy = deepCopy.filter((project) => project.name.toLowerCase().includes(searchText.toLowerCase()));

  return deepCopy;
};

export interface RetroGanttFilters extends GanttFilters {
  startDate?: Date;
  endDate?: Date;
}

export const buildRetroGanttParams = (ganttFilters: RetroGanttFilters) => {
  const startFormat = (date: Date) => {
    return `&retro-start=${encodeURIComponent(date.toISOString())}`;
  };

  const endFormat = (date: Date) => {
    return `&retro-end=${encodeURIComponent(date.toISOString())}`;
  };

  const params =
    (ganttFilters.startDate ? startFormat(ganttFilters.startDate) : '') +
    (ganttFilters.endDate ? endFormat(ganttFilters.endDate) : '');

  return buildGanttSearchParams(ganttFilters, params);
};

export const buildGanttSearchParams = (ganttFilters: GanttFilters, additionalParams?: string): string => {
  const carFormat = (name: string) => {
    return `&car=${encodeURIComponent(name)}`;
  };

  const teamTypeFormat = (name: string) => {
    return `&teamType=${encodeURIComponent(name)}`;
  };

  const teamFormat = (name: string) => {
    return `&team=${encodeURIComponent(name)}`;
  };

  const newParams =
    '?' +
    ganttFilters.showCars.map((car) => carFormat(car.toString())).join('') +
    ganttFilters.showTeamTypes.map(teamTypeFormat).join('') +
    ganttFilters.showTeams.map(teamFormat).join('') +
    (ganttFilters.showOnlyOverdue ? `&overdue=${ganttFilters.showOnlyOverdue}` : '') +
    (ganttFilters.hideTasks ? `&hideTasks=${ganttFilters.hideTasks}` : '') +
    (additionalParams ?? '');

  return newParams;
};

const UserDisplay = ({ user, label }: { user?: BaseUser; label: string }) => {
  const theme = useTheme();
  return (
    <Typography color={theme.palette.text.primary}>
      {label}: {fullNamePipe(user)}
    </Typography>
  );
};

const getBlockingGanttTasks = <T extends GanttWorkPackage>(
  workPackage: T,
  allWorkPackages: T[],
  transformation: (wp: T, all: T[]) => GanttTaskData<T>
): GanttTaskData<T>[] => {
  return workPackage.blocking
    .map((wbsNum) => {
      const workPackage = allWorkPackages.find((wp) => wbsPipe(wp.wbsNum) === wbsPipe(wbsNum));
      if (workPackage) {
        return transformation(workPackage, allWorkPackages);
      }
      return undefined;
    })
    .filter((wp) => !!wp);
};

export const transformTaskToGanttTask = <T extends GanttProjectTask>(task: T, end: Date): GanttTask<T> => {
  return {
    id: task.taskId,
    element: task,

    name: task.title,
    start: new Date(task.startDate?.valueOf() ?? task.deadline?.valueOf() ?? end),
    end: new Date(task.deadline?.valueOf() ?? end.valueOf()),
    endIsInclusive: true,

    events: [],
    blocking: [],
    children: [],
    overlays: [],

    tooltip: {
      upperRightDisplay: <Typography>Creator: {fullNamePipe(task.createdBy)}</Typography>,
      lowerRightDisplay: <Typography>Assignees: {task.assignees.map(fullNamePipe).join(', ')}</Typography>
    },
    styles: {
      color: GanttWorkPackageTextColor,
      backgroundColor: ganttTaskColorPipe(task.status)
    },
    onClick: () => window.open(`/projects`, '_blank'),
    root: false
  };
};

export const transformWorkPackageToGanttTask = <T extends GanttWorkPackage>(
  workPackage: T,
  allWorkPackages: T[]
): GanttTask<T> => {
  return {
    id: workPackage.id,
    element: workPackage,

    name: workPackage.name,
    start: workPackage.startDate,
    end: workPackage.endDate,

    events: workPackage.events.map(transformDesignReviewEventToGanttEvent),
    blocking: getBlockingGanttTasks(workPackage, allWorkPackages, transformWorkPackageToGanttTask),
    children: [],
    overlays: [],

    tooltip: {
      upperRightDisplay: <UserDisplay user={workPackage.lead} label="Lead" />,
      lowerRightDisplay: <UserDisplay user={workPackage.manager} label="Manager" />
    },
    styles: {
      color: GanttWorkPackageTextColor,
      backgroundColor: ganttWorkPackageStageColorPipe(workPackage.stage, workPackage.status)
    },
    onClick: () => window.open(`/projects/${wbsPipe(workPackage.wbsNum)}`, '_blank'),
    root: false
  };
};

/** The project bar both gantt charts draw: its work packages and tasks as rows, and as overlays when it's collapsed */
export const transformProjectToGanttTask = (
  project: BaseProject & { workPackages: GanttWorkPackage[]; tasks: GanttProjectTask[] },
  hideTasks: boolean = false
): GanttTask<BaseWbsElement | GanttProjectTask> => {
  const startDate = getProjectStartDate(project);

  const endDate = getProjectEndDate(project);

  const taskList = hideTasks ? [] : project.tasks;

  return {
    id: project.id,
    element: project,

    name: project.name,
    start: startDate,
    end: endDate,
    blocking: [],
    children: [
      ...project.workPackages.map((workPackage) => transformWorkPackageToGanttTask(workPackage, project.workPackages)),
      ...taskList.map((task) => transformTaskToGanttTask(task, endDate))
    ],
    overlays: [
      ...project.workPackages.map((wp) => transformWorkPackageToGanttTask(wp, project.workPackages)),
      ...taskList.map((task) => transformTaskToGanttTask(task, endDate))
    ],
    events: [],
    tooltip: {
      upperRightDisplay: <UserDisplay user={project.lead} label="Lead" />,
      lowerRightDisplay: <UserDisplay user={project.manager} label="Manager" />
    },
    onClick: () => window.open(`/projects/${wbsPipe(project.wbsNum)}`, '_blank'),
    root: true
  };
};

// a retrospective project is the standard project bar, with the same rows and collapsed preview,
// plus the original dates of the project and of each of its work packages
export const transformRetrospectiveProjectToGanttTask = (
  project: RetrospectiveProject,
  hideTasks: boolean = false
): GanttTask<BaseWbsElement | GanttProjectTask> => {
  const projectTask = transformProjectToGanttTask(project, hideTasks);

  // each work package as it was originally scheduled
  const originalWorkPackages = project.workPackages.map((wp) => ({
    ...wp,
    startDate: wp.originalStartDate,
    endDate: addWeeksToDate(wp.originalStartDate, wp.originalDuration)
  }));

  // task rows have no original dates, so they're left as is
  const addOriginalDates = (row: GanttTask<BaseWbsElement | GanttProjectTask>) => {
    const workPackage = originalWorkPackages.find((wp) => wp.id === row.id);
    if (!workPackage) return row;
    return { ...row, retro: { comparativeStart: workPackage.startDate, comparativeEnd: workPackage.endDate } };
  };

  // the project's original span follows the same rule as its bar (its work packages and all its tasks, even hidden
  // ones), using the work packages' original dates; tasks have no history, so they count at their current dates.
  // A project without work packages has no schedule history, so it gets no bracket
  const originalProject = { ...project, workPackages: originalWorkPackages };
  const hasHistory = originalWorkPackages.length > 0;

  return {
    ...projectTask,
    children: projectTask.children.map(addOriginalDates),
    overlays: projectTask.overlays.map(addOriginalDates),
    retro: {
      comparativeStart: hasHistory ? getProjectStartDate(originalProject) : undefined,
      comparativeEnd: hasHistory ? getProjectEndDate(originalProject) : undefined
    }
  };
};

export const constructCollectionsFromTeamPreviewAndProjects = <T extends BaseProject & GanttProjectSpan>(
  teams: TeamPreview[],
  projects: T[],
  filters: GanttFilters,
  searchText: string,
  projectTransformation: (project: T, hideTasks?: boolean) => GanttTaskData<BaseWbsElement | GanttProjectTask>,
  reviver: (project: T) => T
): GanttCollection<TeamPreview, BaseWbsElement | GanttProjectTask>[] => {
  const projectMap = new Map<string, T[]>();
  projects.forEach((project) => {
    project.teams.forEach((team) => {
      if (projectMap.has(team.teamId)) {
        projectMap.set(team.teamId, [...projectMap.get(team.teamId)!, project]);
      } else {
        projectMap.set(team.teamId, [project]);
      }
    });
  });

  const hideTasks = filters.hideTasks ?? false;

  return teams.map((team) => ({
    id: team.teamId, // keeps edit mode stable in each team section
    element: team,
    tasks: filterGanttProjects(projectMap.get(team.teamId) ?? [], filters, searchText, team, reviver).map((project) =>
      projectTransformation(project, hideTasks)
    ),
    title: team.teamName
  }));
};

/**
 * Whether there are teams to show but none of them has a project, e.g. after filtering.
 * Collections start out empty until the data loads, so that case doesn't count as empty.
 * @param collections The collections passed to the Gantt chart
 */
export const isGanttChartEmpty = <E, T>(collections: GanttCollection<E, T>[]) =>
  collections.length > 0 && collections.every((collection) => collection.tasks.length === 0);

/**
 * Comparator to sort WBS Numbers in ascending order.
 * @param a WBS Number 1
 * @param b WBS Number 2
 */
export const sortWbs = (a: { wbsNum: WbsNumber }, b: { wbsNum: WbsNumber }) => {
  const aWbsNum = a.wbsNum;
  const bWbsNum = b.wbsNum;
  if (aWbsNum.carNumber !== bWbsNum.carNumber) {
    return aWbsNum.carNumber - bWbsNum.carNumber;
  }
  if (aWbsNum.projectNumber !== bWbsNum.projectNumber) {
    return aWbsNum.projectNumber - bWbsNum.projectNumber;
  }
  return aWbsNum.workPackageNumber - bWbsNum.workPackageNumber;
};

export const ganttDesignReviewEventStatusColorPipe = (status: EventStatus) => {
  return status !== EventStatus.UNCONFIRMED ? '#712f99' : '#876e96';
};

// Maps task status to the desired color for Gantt Chart
export const ganttTaskColorPipe = (status: TaskStatus) => {
  switch (status) {
    case TaskStatus.IN_BACKLOG:
      return '#80CBC4';
    case TaskStatus.IN_PROGRESS:
      return '#26A69A';
    case TaskStatus.DONE:
      return '#00695C';
  }
};

// maps stage and status to the desired color for Gantt Chart
export const ganttWorkPackageStageColorPipe: (stage: WorkPackageStage | undefined, status: WbsElementStatus) => string = (
  stage,
  status
) => {
  if (status === WbsElementStatus.Active) {
    switch (stage) {
      case WorkPackageStage.Research:
        return orange[800];
      case WorkPackageStage.Design:
        return green[800];
      case WorkPackageStage.Manufacturing:
        return indigo[600];
      case WorkPackageStage.Install:
        return pink[500];
      case WorkPackageStage.Testing:
        return '#44a0b1';
      default:
        return grey[500];
    }
  } else if (status === WbsElementStatus.Inactive) {
    switch (stage) {
      case WorkPackageStage.Research:
        return orange[500];
      case WorkPackageStage.Design:
        return green[600];
      case WorkPackageStage.Manufacturing:
        return indigo[400];
      case WorkPackageStage.Install:
        return pink[300];
      case WorkPackageStage.Testing:
        return '#55c7dd';
      default:
        return grey[500];
    }
  } else {
    switch (stage) {
      case WorkPackageStage.Research:
        return deepOrange[800];
      case WorkPackageStage.Design:
        return green[900];
      case WorkPackageStage.Manufacturing:
        return indigo[900];
      case WorkPackageStage.Install:
        return pink[800];
      case WorkPackageStage.Testing:
        return '#2d6b77';
      default:
        return grey[500];
    }
  }
};

export const GanttWorkPackageTextColor: string = '#ffffff';

export type HighlightTaskComparator<T> = (a: T, b: T) => boolean;
/**
 * Determines if the highlighted change is on a tasks root task.
 * @param highlightedChange The highlighted change
 * @param rootTask The root task of the current tasks
 */
export const isHighlightedChangeOnGanttTask = <T,>(
  highlightedChange: RequestEventChange<T>,
  rootTask: GanttTask<T>,
  highlightTaskComparator: HighlightTaskComparator<T>
): boolean => {
  return highlightedChange && highlightTaskComparator(highlightedChange.element, rootTask.element);
};

export const constructFinalizedChanges = (
  originalProjects: ProjectGanttItem[],
  updatedProjects: ProjectGanttItem[],
  changes: GanttChange<BaseWbsElement | GanttProjectTask>[]
) => {
  const aggregatedSet: Set<string> = new Set();

  // Determine which elements were affected
  changes.forEach((ganttChange) => aggregatedSet.add(projectWbsPipe(ganttChange.element.wbsNum)));
  updatedProjects.forEach((project) => aggregatedSet.add(projectWbsPipe(project.wbsNum)));

  const eventChanges: RequestEventChange<ProjectGanttItem>[] = [];

  aggregatedSet.forEach((wbsString) => {
    const wbsNum = validateWBS(wbsString);
    const originalProject = originalProjects.find((project) => wbsPipe(project.wbsNum) === wbsPipe(wbsNum));
    const updatedProject = updatedProjects.find((project) => wbsPipe(project.wbsNum) === wbsPipe(wbsNum));

    if (originalProject && updatedProject) {
      eventChanges.push({
        changeId: uuidv4(),
        type: 'edit-task',
        prevEnd: getProjectEndDate(originalProject),
        prevStart: getProjectStartDate(originalProject),
        newStart: getProjectStartDate(updatedProject),
        newEnd: getProjectEndDate(updatedProject),
        element: updatedProject
      });
    } else if (updatedProject) {
      eventChanges.push({
        changeId: uuidv4(),
        type: 'create-task',
        prevEnd: undefined,
        prevStart: undefined,
        newStart: getProjectStartDate(updatedProject),
        newEnd: getProjectEndDate(updatedProject),
        element: updatedProject
      });
    }
  });

  return eventChanges;
};

export const isProjectPreview = (wbsPreview: BaseWbsElement | GanttProjectTask): wbsPreview is ProjectGanttItem => {
  return 'workPackages' in wbsPreview;
};

export const useGanttFilters = (key: string) => {
  const query = useQuery();
  const history = useHistory();

  const filters: RetroGanttFilters = useMemo(() => {
    const showCars = query.getAll('car').map((car) => parseInt(car));

    const showTeamTypes = query.getAll('teamType');

    const showTeams = query.getAll('team');

    const showOnlyOverdue = query.get('overdue') ? query.get('overdue') === 'true' : undefined;

    const hideTasks = query.get('hideTasks') ? query.get('hideTasks') === 'true' : undefined;

    const retroStartDate = query.get('retro-start') ? new Date(query.get('retro-start')!) : undefined;

    const retroEndDate = query.get('retro-end') ? new Date(query.get('retro-end')!) : undefined;

    return {
      showCars,
      showTeamTypes,
      showTeams,
      showOnlyOverdue,
      hideTasks,
      startDate: retroStartDate,
      endDate: retroEndDate
    };
  }, [query]);

  const setFilters = (updates: RetroGanttFilters) => {
    history.push({ search: buildRetroGanttParams(updates) }, { replace: false });
    localStorage.setItem(key, JSON.stringify(updates));
  };

  useEffect(() => {
    const hasQueryParams = Array.from(query.entries()).length > 0;
    if (!hasQueryParams) {
      const stored = localStorage.getItem(key);
      if (stored) {
        const saved = JSON.parse(stored);
        history.push(
          {
            search: buildRetroGanttParams({
              ...saved,
              startDate: saved.startDate ? new Date(saved.startDate) : undefined,
              endDate: saved.endDate ? new Date(saved.endDate) : undefined
            })
          },
          { replace: false }
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { filters, setFilters };
};
