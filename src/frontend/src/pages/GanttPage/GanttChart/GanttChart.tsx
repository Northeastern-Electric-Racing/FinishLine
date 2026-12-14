import { Box, Typography, useTheme } from '@mui/material';
import { BaseDateMarker } from 'shared';
import {
  GanttChange,
  GanttCollection,
  GanttTask,
  GanttTimeWindow,
  GANTT_MARKER_LABEL_GAP_PX,
  GANTT_MARKER_LABEL_MAX_WIDTH_PX,
  GANTT_MARKER_LABEL_ROW_HEIGHT_PX,
  getDateMarkerLines,
  getDateOffsetPx,
  getGanttScale,
  HighlightTaskComparator,
  RequestEventChange
} from '../../../utils/gantt.utils';
import GanttChartCollectionSection from './GanttChartCollectionSection';
import { GanttChartTimeline } from './GanttChartComponents/GanttChartTimeline';
import { startOfDay } from 'date-fns';
import { useCallback, useMemo, useState } from 'react';

export interface GanttEditability<E, T> {
  highlightTaskComparator: HighlightTaskComparator<T>;
  highlightSubtaskComparator: HighlightTaskComparator<T>;
  onNewTaskPressed: (collection: GanttCollection<E, T>) => void;
  onNewSubTaskPressed: (parent: GanttTask<T>) => void;
  createTaskTitle: string;
  onEditPressed: (collection: GanttCollection<E, T>) => void;
  onSavePressed: () => void;
  onCancelChanges: (collection: GanttCollection<E, T>) => void;
  onCreateChange: (change: GanttChange<T>) => void;
  highlightedChange: RequestEventChange<T>;
}

interface GanttChartProps<E, T> {
  startDate: Date; // earliest date the chart needs to show; padding is added based on the time window
  endDate: Date; // latest date the chart needs to show
  collections: GanttCollection<E, T>[];
  editability?: GanttEditability<E, T>;
  timeWindow?: GanttTimeWindow;
  dateMarkers?: BaseDateMarker[];
  todayClickCount?: number; // how many times the page's Today button has been clicked; each click scrolls back to today
}

const GanttChart = <E, T>({
  startDate,
  endDate,
  collections,
  editability,
  timeWindow = GanttTimeWindow.HalfYear, // closest to the chart's original layout, for pages without a view selector
  dateMarkers = [],
  todayClickCount
}: GanttChartProps<E, T>) => {
  const theme = useTheme();
  const today = startOfDay(new Date());
  // today is always on the chart so the timeline has something to scroll to, even when all the data is in the past or future.
  // keyed on the timestamps so new Date objects for the same dates don't rebuild the scale
  const startTime = Math.min(startDate.getTime(), today.getTime());
  const endTime = Math.max(endDate.getTime(), today.getTime());
  const scale = useMemo(
    () => getGanttScale(new Date(startTime), new Date(endTime), timeWindow),
    [startTime, endTime, timeWindow]
  );

  const isTodayOnChart = today >= scale.start && today < scale.end;
  // centered on today's date
  const todayOffsetPx = getDateOffsetPx(today, scale.start, scale.pixelsPerDay) + scale.pixelsPerDay / 2;

  // one line per day, so markers on the same date share a line and stack their labels
  const dateMarkerLines = getDateMarkerLines(dateMarkers, scale);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  return (
    <Box
      sx={{
        width: '100%',
        height: { xs: 'calc(100vh - 9.5rem )', md: 'calc(100vh - 6.25rem)' },
        overflow: 'scroll',
        position: 'relative',
        // lets the rows area fill the chart's height, so the today and marker lines still show when no rows do
        display: 'flex',
        flexDirection: 'column',
        '&::-webkit-scrollbar': {
          display: 'none'
        },
        scrollbarWidth: 'none', // Firefox
        msOverflowStyle: 'none' // IE and Edge
      }}
    >
      <GanttChartTimeline scale={scale} todayClickCount={todayClickCount} />
      <Box sx={{ position: 'relative', flexGrow: 1 }}>
        {collections.map((collection) => {
          return collection.tasks ? (
            <GanttChartCollectionSection
              scale={scale}
              collection={collection}
              editability={editability}
              toggleExpanded={toggleExpanded}
              expanded={expanded}
              key={collection.id}
            />
          ) : (
            <></>
          );
        })}

        {isTodayOnChart && (
          <Box
            sx={{
              position: 'absolute',
              // collection rows are indented by spacing(2)
              left: `calc(${theme.spacing(2)} + ${todayOffsetPx}px)`,
              top: 0,
              bottom: 0,
              width: '1px',
              backgroundColor: theme.palette.info.main,
              zIndex: 3,
              pointerEvents: 'none'
            }}
          />
        )}

        {dateMarkerLines.map(({ dayTime, offsetPx, markers, labelOnLeft, row }) => (
          <Box
            key={dayTime}
            sx={{
              position: 'absolute',
              // collection rows are indented by spacing(2)
              left: `calc(${theme.spacing(2)} + ${offsetPx}px)`,
              top: 0,
              bottom: 0,
              width: '1px',
              backgroundColor: theme.palette.warning.main,
              zIndex: 3,
              pointerEvents: 'none'
            }}
          >
            <Box
              sx={{
                // sticks just under the timeline header (2rem + 1.75rem rows + spacing(1) bottom padding)
                // so labels stay visible while scrolling down, pushed down a row for each label row above it
                position: 'sticky',
                top: `calc(3.75rem + ${theme.spacing(1)} + ${row * GANTT_MARKER_LABEL_ROW_HEIGHT_PX}px)`,
                width: 'max-content',
                display: 'flex',
                flexDirection: 'column',
                ...(labelOnLeft
                  ? { alignItems: 'flex-end', transform: `translateX(calc(-100% - ${GANTT_MARKER_LABEL_GAP_PX}px))` }
                  : { ml: `${GANTT_MARKER_LABEL_GAP_PX}px` })
              }}
            >
              {markers.map((marker) => (
                <Typography
                  key={marker.dateMarkerId}
                  variant="caption"
                  noWrap
                  sx={{
                    maxWidth: GANTT_MARKER_LABEL_MAX_WIDTH_PX,
                    lineHeight: `${GANTT_MARKER_LABEL_ROW_HEIGHT_PX}px`,
                    color: theme.palette.warning.main,
                    fontWeight: 'bold',
                    backgroundColor: theme.palette.background.default,
                    px: 0.5
                  }}
                >
                  {marker.name}
                </Typography>
              ))}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
};

export default GanttChart;
