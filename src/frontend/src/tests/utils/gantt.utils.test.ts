/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import {
  buildGanttSearchParams,
  sortWbs,
  getColumns,
  isCurrentColumn,
  getPixelsPerDay,
  getDateOffsetPx,
  getElementWidthPx,
  snapToColumn,
  getColumnWidthPx,
  getGanttScale,
  getElementPositionPx,
  getHeaderGroups,
  getGanttDateBounds,
  getTaskDateRanges,
  getRetroBoxBottomEdges,
  getRetroBoxOutlinePath,
  formatColumnLabel,
  formatGroupLabel,
  GanttTimeUnit,
  GanttTimeWindow,
  GANTT_MIN_ELEMENT_PX,
  getDrawnEnd,
  getDateMarkerLines,
  transformRetrospectiveProjectToGanttTask
} from '../../utils/gantt.utils';
import { BaseDateMarker, GanttProjectTask, RetrospectiveProject, RetrospectiveWorkPackage, WbsNumber } from 'shared';

const exampleWBS1: WbsNumber = {
  carNumber: 0,
  projectNumber: 0,
  workPackageNumber: 0
};

const exampleWBS2: WbsNumber = {
  carNumber: 0,
  projectNumber: 1,
  workPackageNumber: 2
};

const exampleWBS3: WbsNumber = {
  carNumber: 0,
  projectNumber: 7,
  workPackageNumber: 12
};

const exampleWBS4: WbsNumber = {
  carNumber: 1,
  projectNumber: 56,
  workPackageNumber: 44
};

const exampleWBS5: WbsNumber = {
  carNumber: 1,
  projectNumber: 7,
  workPackageNumber: 12
};

const exampleWBS6: WbsNumber = {
  carNumber: 1,
  projectNumber: 2,
  workPackageNumber: 12
};

const exampleWBS7: WbsNumber = {
  carNumber: 1,
  projectNumber: 2,
  workPackageNumber: 44
};

describe('Sort WBS Numbers', () => {
  it('equal wbsNums, asc', () => {
    expect(sortWbs({ wbsNum: exampleWBS1 }, { wbsNum: exampleWBS1 })).toEqual(0);
  });

  it('equal wbsNums with different values for each part', () => {
    expect(sortWbs({ wbsNum: exampleWBS2 }, { wbsNum: exampleWBS2 })).toEqual(0);
  });

  it('a.carNumber < b.carNumber', () => {
    expect(sortWbs({ wbsNum: exampleWBS3 }, { wbsNum: exampleWBS4 })).toBeLessThan(0);
  });

  it('a.carNumber > b.carNumber', () => {
    expect(sortWbs({ wbsNum: exampleWBS4 }, { wbsNum: exampleWBS3 })).toBeGreaterThan(0);
  });

  it('a.projectNumber < b.projectNumber', () => {
    expect(sortWbs({ wbsNum: exampleWBS5 }, { wbsNum: exampleWBS4 })).toBeLessThan(0);
  });

  it('a.projectNumber > b.projectNumber', () => {
    expect(sortWbs({ wbsNum: exampleWBS4 }, { wbsNum: exampleWBS5 })).toBeGreaterThan(0);
  });

  it('a.workPackageNumber < b.workPackageNumber', () => {
    expect(sortWbs({ wbsNum: exampleWBS6 }, { wbsNum: exampleWBS7 })).toBeLessThan(0);
  });

  it('a.workPackageNumber > b.workPackageNumber', () => {
    expect(sortWbs({ wbsNum: exampleWBS7 }, { wbsNum: exampleWBS6 })).toBeGreaterThan(0);
  });
});

describe('Gantt time window columns', () => {
  // Wednesday, March 4, 2026 through Wednesday, March 25, 2026
  const start = new Date(2026, 2, 4);
  const end = new Date(2026, 2, 25);

  it('day columns include every day', () => {
    const columns = getColumns(start, end, GanttTimeUnit.Day);
    expect(columns.length).toBe(22);
    expect(columns[0]).toEqual(new Date(2026, 2, 4));
  });

  it('week columns start on the Monday of the first week', () => {
    const columns = getColumns(start, end, GanttTimeUnit.Week);
    expect(columns).toEqual([new Date(2026, 2, 2), new Date(2026, 2, 9), new Date(2026, 2, 16), new Date(2026, 2, 23)]);
  });

  it('month columns start on the first of each month', () => {
    const columns = getColumns(new Date(2026, 0, 15), new Date(2026, 3, 1), GanttTimeUnit.Month);
    expect(columns).toEqual([new Date(2026, 0, 1), new Date(2026, 1, 1), new Date(2026, 2, 1), new Date(2026, 3, 1)]);
  });
});

describe('Gantt time window current column', () => {
  const today = new Date(2026, 9, 28, 15, 30); // Wednesday, October 28, 2026, mid-afternoon

  it('matches the same day regardless of time', () => {
    expect(isCurrentColumn(new Date(2026, 9, 28), GanttTimeUnit.Day, today)).toBe(true);
    expect(isCurrentColumn(new Date(2026, 9, 27), GanttTimeUnit.Day, today)).toBe(false);
  });

  it('matches any day in the same Monday-starting week', () => {
    expect(isCurrentColumn(new Date(2026, 9, 26), GanttTimeUnit.Week, today)).toBe(true);
    expect(isCurrentColumn(new Date(2026, 10, 1), GanttTimeUnit.Week, today)).toBe(true);
    expect(isCurrentColumn(new Date(2026, 9, 25), GanttTimeUnit.Week, today)).toBe(false);
  });

  it('matches any day in the same month', () => {
    expect(isCurrentColumn(new Date(2026, 9, 1), GanttTimeUnit.Month, today)).toBe(true);
    expect(isCurrentColumn(new Date(2026, 10, 1), GanttTimeUnit.Month, today)).toBe(false);
  });
});

describe('Gantt time window sizing', () => {
  it('fits the visible span into the viewport', () => {
    expect(getPixelsPerDay(GanttTimeWindow.Week, 1400)).toBe(100);
  });

  it('positions dates by day', () => {
    expect(getDateOffsetPx(new Date(2026, 2, 11), new Date(2026, 2, 1), 5)).toBe(50);
  });

  it('uses the real length when it is above the minimum', () => {
    expect(getElementWidthPx(new Date(2026, 2, 2), new Date(2026, 2, 30), 2)).toBe(56);
  });

  it('widens a short element to the minimum width', () => {
    expect(getElementWidthPx(new Date(2026, 2, 2), new Date(2026, 2, 9), 2)).toBe(GANTT_MIN_ELEMENT_PX);
  });

  it('gives a same-day element the minimum width', () => {
    expect(getElementWidthPx(new Date(2026, 2, 2), new Date(2026, 2, 2), 100)).toBe(GANTT_MIN_ELEMENT_PX);
  });
});

describe('Gantt time window snapping', () => {
  it('snaps to the start of the current week when early in the week', () => {
    expect(snapToColumn(new Date(2026, 2, 4), GanttTimeUnit.Week)).toEqual(new Date(2026, 2, 2));
  });

  it('snaps to the start of the next week when late in the week', () => {
    expect(snapToColumn(new Date(2026, 2, 7), GanttTimeUnit.Week)).toEqual(new Date(2026, 2, 9));
  });

  it('snaps to the nearest month', () => {
    expect(snapToColumn(new Date(2026, 2, 10), GanttTimeUnit.Month)).toEqual(new Date(2026, 2, 1));
    expect(snapToColumn(new Date(2026, 2, 25), GanttTimeUnit.Month)).toEqual(new Date(2026, 3, 1));
  });
});

describe('Gantt time window column widths', () => {
  it('gives week columns seven days', () => {
    expect(getColumnWidthPx(new Date(2026, 2, 2), GanttTimeUnit.Week, 10)).toBe(70);
  });

  it('gives month columns their real length', () => {
    expect(getColumnWidthPx(new Date(2026, 1, 1), GanttTimeUnit.Month, 10)).toBe(280);
    expect(getColumnWidthPx(new Date(2026, 2, 1), GanttTimeUnit.Month, 10)).toBe(310);
  });
});

describe('Gantt chart scale', () => {
  const dataStart = new Date(2026, 2, 4); // Wednesday, March 4, 2026
  const dataEnd = new Date(2026, 4, 20); // Wednesday, May 20, 2026

  it('pads one visible span on each side and lines up with columns', () => {
    const scale = getGanttScale(dataStart, dataEnd, GanttTimeWindow.Month, 1400);
    expect(scale.start).toEqual(new Date(2025, 11, 29)); // Monday of the week two months before (Sunday, Jan 4)
    expect(scale.end).toEqual(new Date(2026, 6, 27)); // Monday after the week two months after
    expect(scale.columns[0]).toEqual(scale.start);
    expect(scale.columns.every((column) => column.getDay() === 1)).toBe(true);
  });

  it('makes the chart as wide as its days', () => {
    const scale = getGanttScale(dataStart, dataEnd, GanttTimeWindow.Week, 1400);
    expect(scale.pixelsPerDay).toBe(100);
    expect(scale.widthPx).toBe(scale.columns.length * 100);
  });

  it('uses month columns in year view', () => {
    const scale = getGanttScale(dataStart, dataEnd, GanttTimeWindow.Year);
    expect(scale.columns.every((column) => column.getDate() === 1)).toBe(true);
  });
});

describe('Gantt element positions', () => {
  const scale = getGanttScale(new Date(2026, 2, 2), new Date(2026, 2, 30), GanttTimeWindow.Week, 1400);

  it('places an element at its start date', () => {
    const start = new Date(2026, 2, 2);
    const position = getElementPositionPx(start, new Date(2026, 2, 5), scale);
    expect(position.left).toBe(14 * 100); // two week padding before the data
    expect(position.width).toBe(300);
  });

  it('applies the minimum width', () => {
    const yearScale = getGanttScale(new Date(2026, 2, 2), new Date(2026, 2, 30), GanttTimeWindow.Year);
    const position = getElementPositionPx(new Date(2026, 2, 2), new Date(2026, 2, 9), yearScale);
    expect(position.width).toBe(GANTT_MIN_ELEMENT_PX);
  });

  it('clips elements that run off the start of the chart', () => {
    const position = getElementPositionPx(new Date(2026, 1, 1), new Date(2026, 1, 20), scale);
    expect(position.left).toBe(0);
    expect(position.width).toBe(400); // Feb 16 (chart start) to Feb 20
  });
});

describe('Gantt header groups', () => {
  it('clips the first and last groups to the chart', () => {
    const scale = getGanttScale(new Date(2026, 2, 2), new Date(2026, 2, 30), GanttTimeWindow.Week, 1400);
    const groups = getHeaderGroups(scale);
    expect(groups[0].start).toEqual(scale.start);
    expect(groups.reduce((total, group) => total + group.widthPx, 0)).toBe(scale.widthPx);
  });

  it('formats labels by unit', () => {
    expect(formatColumnLabel(new Date(2026, 2, 9), GanttTimeUnit.Week)).toBe('9');
    expect(formatColumnLabel(new Date(2026, 2, 9), GanttTimeUnit.Week, true)).toBe('9–15');
    // a week that crosses into the next month
    expect(formatColumnLabel(new Date(2026, 2, 30), GanttTimeUnit.Week, true)).toBe('30–5');
    expect(formatColumnLabel(new Date(2026, 2, 1), GanttTimeUnit.Month)).toBe('Mar');
    expect(formatGroupLabel(new Date(2026, 2, 1), GanttTimeUnit.Month)).toBe('Mar 2026');
    expect(formatGroupLabel(new Date(2026, 0, 1), GanttTimeUnit.Year)).toBe('2026');
  });
});

describe('Task date ranges', () => {
  const task = (startDate?: Date, deadline?: Date) => ({ startDate, deadline }) as GanttProjectTask;

  it('covers from the start date through the whole deadline day', () => {
    expect(getTaskDateRanges([task(new Date(2027, 3, 5), new Date(2027, 3, 6))])).toEqual([
      { startDate: new Date(2027, 3, 5), endDate: new Date(2027, 3, 7) }
    ]);
  });

  it('uses the deadline as the start when there is no start date', () => {
    expect(getTaskDateRanges([task(undefined, new Date(2027, 3, 6))])).toEqual([
      { startDate: new Date(2027, 3, 6), endDate: new Date(2027, 3, 7) }
    ]);
  });

  it('leaves out tasks with no deadline', () => {
    expect(getTaskDateRanges([task(new Date(2027, 3, 5))])).toEqual([]);
  });
});

describe('Gantt date bounds', () => {
  it('finds the earliest start and latest end', () => {
    const bounds = getGanttDateBounds([
      { startDate: new Date(2026, 2, 9), endDate: new Date(2026, 3, 6) },
      { startDate: new Date(2026, 2, 2), endDate: new Date(2026, 2, 16) }
    ]);
    expect(bounds).toEqual({ start: new Date(2026, 2, 2), end: new Date(2026, 3, 6) });
  });
});

describe('Gantt drawn end', () => {
  it('ends the bar on the end date when the end is exclusive', () => {
    expect(getDrawnEnd({ end: new Date(2026, 2, 9) })).toEqual(new Date(2026, 2, 9));
  });

  it('covers the whole end day when the end is inclusive', () => {
    expect(getDrawnEnd({ end: new Date(2026, 2, 9), endIsInclusive: true })).toEqual(new Date(2026, 2, 10));
  });
});

describe('Retrospective project rows', () => {
  const wbs = (workPackageNumber: number): WbsNumber => ({ carNumber: 1, projectNumber: 1, workPackageNumber });

  // WP 1 blocks WP 2, so WP 2 is waiting on WP 1
  const wp1 = {
    id: 'wp-1',
    name: 'WP 1',
    wbsNum: wbs(1),
    startDate: new Date(2026, 2, 2),
    endDate: new Date(2026, 2, 16),
    blocking: [wbs(2)],
    events: [],
    originalStartDate: new Date(2026, 1, 23),
    originalDuration: 2
  } as unknown as RetrospectiveWorkPackage;
  const wp2 = {
    ...wp1,
    id: 'wp-2',
    name: 'WP 2',
    wbsNum: wbs(2),
    startDate: new Date(2026, 2, 16),
    endDate: new Date(2026, 2, 30),
    blocking: [],
    originalStartDate: new Date(2026, 2, 9)
  } as unknown as RetrospectiveWorkPackage;
  const task = {
    taskId: 'task-1',
    title: 'Order parts',
    wbsNum: wbs(0),
    startDate: new Date(2026, 2, 3),
    deadline: new Date(2026, 2, 10),
    createdBy: { userId: 'u', firstName: 'A', lastName: 'B' },
    assignees: []
  } as unknown as GanttProjectTask;
  const project = {
    id: 'project-1',
    name: 'Project',
    wbsNum: wbs(0),
    teams: [],
    workPackages: [wp1, wp2],
    tasks: [task]
  } as unknown as RetrospectiveProject;

  it('has a row for every work package, including ones waiting on another, then the tasks', () => {
    const rows = transformRetrospectiveProjectToGanttTask(project).children;

    expect(rows.map((row) => row.name)).toEqual(['WP 1', 'WP 2', 'Order parts']);
  });

  it('gives each work package row its original dates', () => {
    const [wp1Row, wp2Row] = transformRetrospectiveProjectToGanttTask(project).children;

    expect(wp1Row.retro).toEqual({ comparativeStart: new Date(2026, 1, 23), comparativeEnd: new Date(2026, 2, 9) });
    expect(wp2Row.retro).toEqual({ comparativeStart: new Date(2026, 2, 9), comparativeEnd: new Date(2026, 2, 23) });
  });

  it('keeps the dependency arrow from a work package to the one waiting on it', () => {
    const [wp1Row] = transformRetrospectiveProjectToGanttTask(project).children;

    expect(wp1Row.blocking.map((row) => row.id)).toEqual(['wp-2']);
  });

  it('leaves out tasks when they are hidden', () => {
    const rows = transformRetrospectiveProjectToGanttTask(project, true).children;

    expect(rows.map((row) => row.name)).toEqual(['WP 1', 'WP 2']);
  });

  it('builds the collapsed preview from the same retrospective rows', () => {
    const { children, overlays } = transformRetrospectiveProjectToGanttTask(project);

    expect(overlays.map((overlay) => overlay.name)).toEqual(['WP 1', 'WP 2', 'Order parts']);
    expect(overlays.map((overlay) => overlay.retro)).toEqual(children.map((row) => row.retro));
  });

  it('leaves tasks out of the collapsed preview when they are hidden', () => {
    const { overlays } = transformRetrospectiveProjectToGanttTask(project, true);

    expect(overlays.map((overlay) => overlay.name)).toEqual(['WP 1', 'WP 2']);
  });

  it("gives the project row its work packages' original span", () => {
    expect(transformRetrospectiveProjectToGanttTask(project).retro).toEqual({
      comparativeStart: new Date(2026, 1, 23),
      comparativeEnd: new Date(2026, 2, 23)
    });
  });

  // like the project bar itself, so a project whose schedule never changed gets a bracket that matches its bar
  it("stretches the project's original span to its tasks, even hidden ones", () => {
    const earlyTask = { ...task, startDate: new Date(2026, 1, 2), deadline: new Date(2026, 3, 6) };
    const projectWithEarlyTask = { ...project, tasks: [earlyTask] } as RetrospectiveProject;

    const projectRow = transformRetrospectiveProjectToGanttTask(projectWithEarlyTask, true);

    expect(projectRow.retro).toEqual({ comparativeStart: new Date(2026, 1, 2), comparativeEnd: new Date(2026, 3, 6) });
    expect(projectRow.retro).toEqual({ comparativeStart: projectRow.start, comparativeEnd: projectRow.end });
  });

  it('gives a project without work packages no bracket', () => {
    const tasksOnly = { ...project, workPackages: [] } as RetrospectiveProject;

    expect(transformRetrospectiveProjectToGanttTask(tasksOnly).retro).toEqual({
      comparativeStart: undefined,
      comparativeEnd: undefined
    });
  });
});

describe('getRetroBoxBottomEdges', () => {
  const box = { left: 100, width: 200 }; // 100 to 300

  it('draws no bottom edge when the bar covers the whole box', () => {
    expect(getRetroBoxBottomEdges(box, { left: 100, width: 200 })).toEqual([]);
    expect(getRetroBoxBottomEdges(box, { left: 50, width: 300 })).toEqual([]);
  });

  it('draws the whole bottom edge when the bar has moved completely away', () => {
    expect(getRetroBoxBottomEdges(box, { left: 400, width: 50 })).toEqual([{ left: 0, width: 200 }]);
    expect(getRetroBoxBottomEdges(box, { left: 0, width: 50 })).toEqual([{ left: 0, width: 200 }]);
  });

  it('draws the edge before the bar when the bar starts later', () => {
    expect(getRetroBoxBottomEdges(box, { left: 180, width: 200 })).toEqual([{ left: 0, width: 80 }]);
  });

  it('draws the edge after the bar when the bar ends earlier', () => {
    expect(getRetroBoxBottomEdges(box, { left: 60, width: 160 })).toEqual([{ left: 120, width: 80 }]);
  });

  it('draws both edges when the bar sits inside the box', () => {
    expect(getRetroBoxBottomEdges(box, { left: 150, width: 50 })).toEqual([
      { left: 0, width: 50 },
      { left: 100, width: 100 }
    ]);
  });
});

describe('getRetroBoxOutlinePath', () => {
  // a 100 x 24 box with 4px corners
  const top = 'L 0 4 A 4 4 0 0 1 4 0 L 96 0 A 4 4 0 0 1 100 4';

  it('leaves the bottom open, with square bottom corners, when the bar is right under the box', () => {
    expect(getRetroBoxOutlinePath(100, 24, [], 4)).toBe(`M 0 24 ${top} L 100 24`);
  });

  it('closes the box with all four corners rounded when the bar has moved away', () => {
    expect(getRetroBoxOutlinePath(100, 24, [{ left: 0, width: 100 }], 4)).toBe(
      `M 96 24 L 4 24 A 4 4 0 0 1 0 20 ${top} L 100 20 A 4 4 0 0 1 96 24`
    );
  });

  it('rounds only the bottom-left corner when the bar starts later', () => {
    expect(getRetroBoxOutlinePath(100, 24, [{ left: 0, width: 30 }], 4)).toBe(
      `M 30 24 L 4 24 A 4 4 0 0 1 0 20 ${top} L 100 24`
    );
  });

  it('rounds only the bottom-right corner when the bar ends earlier', () => {
    expect(getRetroBoxOutlinePath(100, 24, [{ left: 70, width: 30 }], 4)).toBe(
      `M 0 24 ${top} L 100 20 A 4 4 0 0 1 96 24 L 70 24`
    );
  });

  it('rounds both bottom corners when the bar sits inside the box', () => {
    expect(
      getRetroBoxOutlinePath(
        100,
        24,
        [
          { left: 0, width: 30 },
          { left: 70, width: 30 }
        ],
        4
      )
    ).toBe(`M 30 24 L 4 24 A 4 4 0 0 1 0 20 ${top} L 100 20 A 4 4 0 0 1 96 24 L 70 24`);
  });

  it("still rounds the right corner when rounding leaves the edge a hair off the box's width", () => {
    // values getRetroBoxBottomEdges really produces: the edge's start plus its width is 448.5599999999999, not 448.56
    const boxWidth = 448.55999999999995;
    const path = getRetroBoxOutlinePath(boxWidth, 24, [{ left: 1.2999999999999972, width: 447.2599999999999 }], 4);
    expect(path).toContain(`L ${boxWidth} 20 A 4 4 0 0 1 ${boxWidth - 4} 24`);
  });

  it('only rounds a bottom corner as much as the edge leading into it is long', () => {
    expect(getRetroBoxOutlinePath(100, 24, [{ left: 0, width: 2 }], 4)).toBe(
      `M 2 24 L 2 24 A 2 2 0 0 1 0 22 ${top} L 100 24`
    );
  });
});

describe('Date marker lines', () => {
  // week view at 1400px is 100px a day; the chart runs Feb 18 to Jun 3, 2026
  const scale = getGanttScale(new Date(2026, 2, 4), new Date(2026, 4, 20), GanttTimeWindow.Week, 1400);
  const marker = (name: string, date: Date): BaseDateMarker => ({ dateMarkerId: name, name, date });

  it('draws one line per day in date order, sharing a line for markers on the same day and skipping ones off the chart', () => {
    const lines = getDateMarkerLines(
      [
        marker('comp', new Date(2026, 3, 10)),
        marker('freeze', new Date(2026, 2, 2, 15)),
        marker('cost report', new Date(2026, 2, 2)),
        marker('last year', new Date(2025, 5, 1))
      ],
      scale
    );
    expect(lines.map((line) => line.markers.map((m) => m.name))).toEqual([['freeze', 'cost report'], ['comp']]);
    expect(lines[0].offsetPx).toBe(12 * 100 + 50); // 12 days in, centered on the day
  });

  it('keeps short labels on nearby lines in the same row', () => {
    const lines = getDateMarkerLines([marker('SES', new Date(2026, 2, 2)), marker('test', new Date(2026, 2, 3))], scale);
    expect(lines.map((line) => line.row)).toEqual([0, 0]);
  });

  it("moves a line's labels down a row when they would overlap a nearby label", () => {
    const lines = getDateMarkerLines(
      [marker('super super long date marker name', new Date(2026, 2, 2)), marker('test', new Date(2026, 2, 3))],
      scale
    );
    expect(lines.map((line) => line.row)).toEqual([0, 1]);
  });

  it('moves below every stacked label on a nearby line', () => {
    const lines = getDateMarkerLines(
      [
        marker('design freeze', new Date(2026, 2, 2)),
        marker('cost report', new Date(2026, 2, 2)),
        marker('test', new Date(2026, 2, 3))
      ],
      scale
    );
    expect(lines.map((line) => line.row)).toEqual([0, 2]);
  });

  it('reuses the top row once the labels are far enough apart', () => {
    const lines = getDateMarkerLines(
      [
        marker('super super long date marker name', new Date(2026, 2, 2)),
        marker('test', new Date(2026, 2, 3)),
        marker('comp', new Date(2026, 3, 10))
      ],
      scale
    );
    expect(lines.map((line) => line.row)).toEqual([0, 1, 0]);
  });

  it('puts labels on the left of lines near the end of the chart', () => {
    const lines = getDateMarkerLines([marker('comp', new Date(2026, 4, 10)), marker('end', new Date(2026, 5, 2))], scale);
    expect(lines.map((line) => line.labelOnLeft)).toEqual([false, true]);
  });
});

describe('buildGanttSearchParams', () => {
  const specialNames = ['R&D', 'C++', 'Team #1', 'a=b', '100%', 'Plain Team'];

  it('round-trips team, team type and car values through URLSearchParams', () => {
    const params = new URLSearchParams(
      buildGanttSearchParams({
        showCars: [0, 1],
        showTeamTypes: specialNames,
        showTeams: specialNames
      })
    );

    expect(params.getAll('team')).toEqual(specialNames);
    expect(params.getAll('teamType')).toEqual(specialNames);
    expect(params.getAll('car')).toEqual(['0', '1']);
  });
});
