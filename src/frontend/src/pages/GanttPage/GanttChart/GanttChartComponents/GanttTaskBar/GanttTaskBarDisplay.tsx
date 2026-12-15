import { Box, IconButton, Typography, useTheme } from '@mui/material';
import { grey } from '@mui/material/colors';
import { ArrowDropDownIcon } from '@mui/x-date-pickers';
import {
  GanttEvent,
  GanttTask,
  HighlightTaskComparator,
  isHighlightedChangeOnGanttTask,
  OnMouseOverOptions,
  RequestEventChange,
  GanttScale,
  getDrawnEnd,
  getElementPositionPx,
  getRetroBoxBottomEdges,
  getRetroBoxOutlinePath
} from '../../../../../utils/gantt.utils';
import { addDaysToDate } from 'shared';
import { datePipe } from '../../../../../utils/pipes';
import {
  ganttElementPositionStyles,
  ganttTaskBarBackgroundStyles,
  ganttTaskBarContainerStyles,
  RETRO_BOX_CORNER_RADIUS_PX,
  RETRO_BOX_DOT_SPACING_PX,
  RETRO_BOX_HEIGHT_PX,
  RETRO_BOX_LINE_WIDTH_PX,
  retroActualDatesStyles,
  retroBracketLabelStyles,
  retroNameAndDatesStyles,
  taskNameContainerStyles,
  webKitBoxContainerStyles,
  webKitBoxStyles
} from './GanttTaskBarDisplayStyles';
import { CSSProperties } from 'react';
import { ArcherElement } from 'react-archer';

interface GanttTaskBarDisplayProps<T> {
  scale: GanttScale;
  task: GanttTask<T>;
  handleOnMouseOver: (e: React.MouseEvent, task: OnMouseOverOptions) => void;
  handleOnMouseLeave: () => void;
  onShowChildrenToggle: () => void;
  highlightedChange?: RequestEventChange<T>;
  isExpanded: boolean;
  highlightTaskComparator: HighlightTaskComparator<T>;
  highlightSubtaskComparator: HighlightTaskComparator<T>;
}

const GanttTaskBarDisplay = <T,>({
  scale,
  task,
  handleOnMouseOver,
  handleOnMouseLeave,
  onShowChildrenToggle,
  isExpanded,
  highlightedChange,
  highlightSubtaskComparator,
  highlightTaskComparator
}: GanttTaskBarDisplayProps<T>) => {
  const theme = useTheme();
  const hasOverlays = task.overlays.length > 0;

  const taskPosition = getElementPositionPx(task.start, getDrawnEnd(task), scale);

  const ganttTaskBarHoverDetectionBoxStyles: CSSProperties = {
    ...ganttElementPositionStyles(taskPosition),
    height: '2rem',
    border: highlightedChange ? `1px solid ${theme.palette.text.primary}` : `1px solid ${theme.palette.divider}`,
    borderRadius: '0.25rem',
    backgroundColor: task.styles ? task.styles.backgroundColor : theme.palette.background.paper,
    cursor: 'pointer'
  };

  const ganttTaskBarDetailsBoxStyles: CSSProperties = {
    zIndex: 3,
    display: 'flex',
    alignItems: 'center',
    marginTop: hasOverlays ? '-10px' : undefined,
    marginBottom: hasOverlays ? '-10px' : undefined,
    cursor: 'pointer',
    position: 'sticky',
    left: 0,
    width: hasOverlays ? 'fit-content' : '100%'
  };

  const ganttTaskBarChildOverlayStyles = (child: GanttTask<T>): CSSProperties => {
    const { left, width } = getElementPositionPx(child.start, getDrawnEnd(child), scale);
    return {
      position: 'absolute',
      left,
      width,
      height: '2rem',
      border: `1px solid ${theme.palette.divider}`,
      borderRadius: '0.25rem',
      backgroundColor: child.styles ? child.styles.backgroundColor : grey[700],
      cursor: 'pointer',
      zIndex: 2
    };
  };

  const ganttTaskBarEventOverlayStyles = (event: GanttEvent): CSSProperties => {
    return {
      // events are one day wide; window's minimum width keeps them visible when zoomed out
      ...ganttElementPositionStyles(getElementPositionPx(event.date, addDaysToDate(event.date, 1), scale)),
      height: '2rem',
      border: `1px solid ${theme.palette.divider}`,
      borderRadius: '0.25rem',
      backgroundColor: event.color,
      cursor: 'pointer',
      zIndex: 5
    };
  };

  const highlightedChangeBoxStyles = (highlightedChange: RequestEventChange<T>): CSSProperties => {
    return {
      paddingTop: '2px',
      paddingLeft: '5px',
      ...ganttElementPositionStyles(getElementPositionPx(highlightedChange.newStart, highlightedChange.newEnd, scale)),
      height: '2rem',
      border: `1px solid ${theme.palette.text.primary}`,
      borderRadius: '0.25rem',
      backgroundColor: '#ef4345',
      cursor: 'pointer',
      zIndex: 6
    };
  };

  const hasRetroBracket = !!task.retro?.comparativeStart && !!task.retro?.comparativeEnd;

  // a dotted box over the span the element was originally scheduled for
  // drawn as one SVG line to keep rounded corners
  // bottom is only drawn where the current bar isn't directly under
  // only a marker, so the mouse passes through it to the bars underneath
  const retroBoxPosition = hasRetroBracket
    ? getElementPositionPx(task.retro!.comparativeStart!, task.retro!.comparativeEnd!, scale)
    : undefined;

  const retroBracketStyles = (position: { left: number; width: number }): CSSProperties => {
    return {
      ...ganttElementPositionStyles(position),
      position: 'relative',
      height: RETRO_BOX_HEIGHT_PX,
      display: 'flex',
      alignItems: 'center',
      pointerEvents: 'none'
    };
  };

  return (
    <div style={ganttTaskBarContainerStyles()}>
      {hasRetroBracket && (
        <Box sx={ganttTaskBarBackgroundStyles(scale.widthPx)}>
          <div data-testid="retro-bracket" style={retroBracketStyles(retroBoxPosition!)}>
            {/* overflow is visible so the half of the line that falls outside the box isn't clipped */}
            <svg
              width={retroBoxPosition!.width}
              height={RETRO_BOX_HEIGHT_PX}
              style={{ position: 'absolute', top: 0, left: 0, overflow: 'visible' }}
            >
              <path
                data-testid="retro-bracket-outline"
                d={getRetroBoxOutlinePath(
                  retroBoxPosition!.width,
                  RETRO_BOX_HEIGHT_PX,
                  getRetroBoxBottomEdges(retroBoxPosition!, taskPosition),
                  RETRO_BOX_CORNER_RADIUS_PX
                )}
                fill="none"
                stroke={theme.palette.primary.main}
                strokeWidth={RETRO_BOX_LINE_WIDTH_PX}
                strokeLinecap="round"
                strokeDasharray={`0 ${RETRO_BOX_DOT_SPACING_PX}`}
              />
            </svg>
            <Typography sx={retroBracketLabelStyles(theme.palette.text.primary, theme.palette.background.default)}>
              Original: {datePipe(task.retro!.comparativeStart!)} – {datePipe(task.retro!.comparativeEnd!)}
            </Typography>
          </div>
        </Box>
      )}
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
          <div
            style={ganttTaskBarHoverDetectionBoxStyles}
            onMouseOver={(e) => handleOnMouseOver(e, task)}
            onMouseLeave={handleOnMouseLeave}
            onClick={task.onClick}
          >
            <Box sx={webKitBoxContainerStyles()}>
              <div
                style={ganttTaskBarDetailsBoxStyles}
                onMouseOver={(e) => handleOnMouseOver(e, task)}
                onMouseLeave={handleOnMouseLeave}
                onClick={task.onClick}
              >
                {hasOverlays && (
                  <IconButton
                    onClick={(e) => {
                      e.stopPropagation();
                      onShowChildrenToggle();
                    }}
                    sx={{ marginRight: '-15px', marginLeft: '-5px' }}
                  >
                    {isExpanded ? (
                      <ArrowDropDownIcon fontSize="large" />
                    ) : (
                      <ArrowDropDownIcon fontSize="large" sx={{ transform: `rotate(270deg)` }} />
                    )}
                  </IconButton>
                )}
                {task.retro ? (
                  <Box sx={retroNameAndDatesStyles()}>
                    <Typography variant="body1" sx={taskNameContainerStyles(task)} onClick={onShowChildrenToggle}>
                      {task.name}
                    </Typography>
                    <Typography sx={retroActualDatesStyles(task)} onClick={onShowChildrenToggle}>
                      {datePipe(task.start)} – {datePipe(task.end)}
                    </Typography>
                  </Box>
                ) : (
                  <Typography variant="body1" sx={taskNameContainerStyles(task)} onClick={onShowChildrenToggle}>
                    {task.name}
                  </Typography>
                )}
              </div>
              {hasOverlays &&
                task.children.map((childTask) => {
                  return (
                    <div
                      style={ganttTaskBarChildOverlayStyles(childTask)}
                      onMouseOver={(e) => {
                        e.stopPropagation();
                        handleOnMouseOver(e, childTask);
                      }}
                      onMouseLeave={handleOnMouseLeave}
                      onClick={childTask.onClick}
                    />
                  );
                })}
              <Box sx={webKitBoxStyles()} />
            </Box>
          </div>
        </ArcherElement>

        {task.events.map((event) => {
          return (
            <div
              style={ganttTaskBarEventOverlayStyles(event)}
              onMouseOver={(e) => handleOnMouseOver(e, task)}
              onMouseLeave={handleOnMouseLeave}
              onClick={event.onClick}
            >
              <Typography variant="body1" sx={taskNameContainerStyles(task)} onClick={event.onClick}>
                {event.name}
              </Typography>
            </div>
          );
        })}
        {highlightedChange &&
          (task.root
            ? isHighlightedChangeOnGanttTask(highlightedChange, task, highlightTaskComparator)
            : isHighlightedChangeOnGanttTask(highlightedChange, task, highlightSubtaskComparator)) && (
            <div id="proposedChange" style={highlightedChangeBoxStyles(highlightedChange)}>
              <Typography
                variant="body1"
                sx={{
                  color: task.styles ? task.styles.color : '#ffffff',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {task.name}
              </Typography>
            </div>
          )}
      </Box>
    </div>
  );
};

export default GanttTaskBarDisplay;
