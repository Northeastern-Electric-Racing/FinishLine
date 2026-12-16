import { Box, Chip, Typography } from '@mui/material';
import { useTheme } from '@mui/system';
import { CSSProperties, DragEvent, MouseEvent, useRef, useState } from 'react';
import { addDaysToDate } from 'shared';
import {
  GanttChange,
  GanttScale,
  GanttTask,
  GanttTimeUnit,
  GANTT_EDIT_SNAP_DAYS,
  getColumns,
  getDateOffsetPx,
  getDrawnEnd,
  getElementPositionPx
} from '../../../../../utils/gantt.utils';
import { differenceInDays } from 'date-fns';
import {
  ganttElementPositionStyles,
  ganttTaskBarBackgroundStyles,
  ganttTaskBarContainerStyles,
  taskNameContainerStyles,
  webKitBoxContainerStyles,
  webKitBoxStyles
} from './GanttTaskBarDisplayStyles';
import { ArcherElement } from 'react-archer';
import { v4 as uuidv4 } from 'uuid';

interface GanttTaskBarEditProps<T> {
  scale: GanttScale;
  task: GanttTask<T>;
  createChange: (change: GanttChange<T>) => void;
  onAddTaskPressed: (parent: GanttTask<T>) => void;
}

// used to make sure that any changes to the start and end dates are made in whole weeks
const roundToSnap = (days: number) => Math.round(days / GANTT_EDIT_SNAP_DAYS) * GANTT_EDIT_SNAP_DAYS;
const ceilToSnap = (days: number) => Math.ceil(days / GANTT_EDIT_SNAP_DAYS) * GANTT_EDIT_SNAP_DAYS;

export const GanttTaskBarEditView = <T,>({ scale, task, createChange, onAddTaskPressed }: GanttTaskBarEditProps<T>) => {
  const theme = useTheme();
  const [showDropPoints, setShowDropPoints] = useState(false);
  // length of the bar while it is being resized, in days
  const [resizeDays, setResizeDays] = useState<number | undefined>(undefined);
  // where the mouse was when the resize started
  const grabX = useRef(0);
  const isResizing = resizeDays !== undefined;

  // length of the bar as drawn, in days
  const drawnDays = differenceInDays(getDrawnEnd(task), task.start);

  const position = getElementPositionPx(
    task.start,
    isResizing ? addDaysToDate(task.start, resizeDays) : getDrawnEnd(task),
    scale
  );

  const taskBarDisplayStyles: CSSProperties = {
    ...ganttElementPositionStyles(position),
    height: '2rem',
    border: `1px solid ${isResizing ? theme.palette.text.primary : theme.palette.divider}`,
    borderRadius: '0.25rem',
    backgroundColor: task.styles ? task.styles.backgroundColor : theme.palette.background.paper,
    cursor: task.root ? 'default' : 'move'
  };

  const dropPointCellStyles = (weekStart: Date): CSSProperties => ({
    position: 'absolute',
    top: 0,
    left: getDateOffsetPx(weekStart, scale.start, scale.pixelsPerDay) + 1,
    width: GANTT_EDIT_SNAP_DAYS * scale.pixelsPerDay - 2,
    borderRadius: '0.25rem',
    height: '2rem',
    backgroundColor: `color-mix(in srgb, ${theme.palette.background.default}, transparent 75%);`
  });

  const addTaskChipStyles: CSSProperties = {
    gridRow: 1,
    gridColumn: 1,
    justifySelf: 'start',
    alignSelf: 'center',
    marginLeft: `${position.left + position.width + 8}px`
  };

  const hoverContainerBoxStyles: CSSProperties = {
    cursor: task.root ? 'default' : 'ew-resize',
    height: '100%',
    width: '5rem',
    position: 'relative',
    right: '-10'
  };

  const handleMouseDown = (e: MouseEvent<HTMLElement>) => {
    grabX.current = e.clientX;
    setResizeDays(drawnDays);
  };

  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    if (!isResizing) return;

    // measured from where the mouse grabbed the bar, not from the bar's start: a short bar can be drawn wider than its
    // dates (the minimum width), and measuring its drawn width would count that extra width as added days
    const daysMoved = (e.clientX - grabX.current) / scale.pixelsPerDay;
    // only the movement snaps to whole weeks, so a task that isn't a whole number of weeks long (an 8-day task) keeps
    // its length unless the mouse actually moves a week's worth. It can't shrink below a week, or below its own length
    // if it's already shorter than that
    const minDays = Math.min(drawnDays, GANTT_EDIT_SNAP_DAYS);
    setResizeDays(Math.max(minDays, drawnDays + roundToSnap(daysMoved)));
  };

  const handleMouseUp = () => {
    if (isResizing) {
      setResizeDays(undefined);
      if (resizeDays === drawnDays) return;
      createChange({
        id: uuidv4(),
        element: task.element,
        type: 'change-end-date',
        originalEnd: task.end,
        // an inclusive end is the last day the bar covers, not the day after
        newEnd: addDaysToDate(task.start, task.endIsInclusive ? resizeDays - 1 : resizeDays)
      });
    }
  };

  const onDragStart = () => {
    setShowDropPoints(true);
  };
  const onDragEnd = () => {
    setShowDropPoints(false);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  };
  const onDrop = (weekStart: Date) => {
    const daysFromStart = ceilToSnap(differenceInDays(weekStart, task.start));
    createChange({ id: uuidv4(), element: task.element, type: 'shift-by-days', days: daysFromStart });
  };

  return (
    <div style={ganttTaskBarContainerStyles()} onMouseUp={handleMouseUp} onMouseMove={handleMouseMove}>
      {/* Drop areas, one per week. Positioned absolutely so the bar stays on top of them */}
      {showDropPoints &&
        getColumns(scale.start, scale.end, GanttTimeUnit.Week).map((weekStart) => (
          <Box
            key={weekStart.toISOString()}
            onDragOver={onDragOver}
            onDrop={() => onDrop(weekStart)}
            sx={dropPointCellStyles(weekStart)}
          />
        ))}
      <Box sx={ganttTaskBarBackgroundStyles(scale.widthPx)}>
        <ArcherElement
          id={task.id}
          relations={task.blocking.map((blocking) => {
            return {
              targetId: blocking.id,
              targetAnchor: 'left',
              sourceAnchor: 'right',
              style: { strokeDasharray: '5,5', noCurves: true, endMarker: false }
            };
          })}
        >
          <div style={taskBarDisplayStyles}>
            <Box sx={webKitBoxContainerStyles()}>
              <Box draggable={!task.root} onDrag={onDragStart} onDragEnd={onDragEnd} sx={webKitBoxStyles()}>
                <Box sx={{ display: 'flex', flexDirection: 'row' }}>
                  <Typography variant="body1" sx={taskNameContainerStyles(task)}>
                    {task.name}
                  </Typography>
                </Box>
              </Box>

              <Box
                data-testid="gantt-resize-handle"
                sx={hoverContainerBoxStyles}
                onMouseDown={task.root ? undefined : handleMouseDown}
              />
            </Box>
          </div>
        </ArcherElement>
        {task.root && <Chip label={'+'} onClick={() => onAddTaskPressed(task)} sx={addTaskChipStyles} />}
      </Box>
    </div>
  );
};
