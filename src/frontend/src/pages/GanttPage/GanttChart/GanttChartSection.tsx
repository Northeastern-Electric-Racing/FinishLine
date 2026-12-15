/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import {
  GanttChange,
  GanttScale,
  GanttTask,
  HighlightTaskComparator,
  OnMouseOverOptions,
  RequestEventChange
} from '../../../utils/gantt.utils';
import { Box, useTheme } from '@mui/material';
import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import GanttTaskBar from './GanttChartComponents/GanttTaskBar/GanttTaskBar';
import GanttToolTip from './GanttChartComponents/GanttToolTip';
import { ArcherContainer, ArcherContainerRef } from 'react-archer';

interface GanttChartSectionProps<T> {
  scale: GanttScale;
  tasks: GanttTask<T>[];
  isEditMode: boolean;
  createChange: (change: GanttChange<T>) => void;
  highlightedChange?: RequestEventChange<T>;
  onAddTaskPressed: (parentTask: GanttTask<T>) => void;
  highlightTaskComparator: HighlightTaskComparator<T>;
  highlightSubtaskComparator: HighlightTaskComparator<T>;
  toggleExpanded: (id: string) => void;
  expanded: Set<string>;
}

interface GanttTooltipLayerProps {
  updateRef: MutableRefObject<(options: OnMouseOverOptions | undefined, y?: number) => void>;
}

const GanttTooltipLayer: React.FC<GanttTooltipLayerProps> = ({ updateRef }) => {
  const [tooltipOptions, setTooltipOptions] = useState<OnMouseOverOptions | undefined>(undefined);
  const [cursorY, setCursorY] = useState(0);

  updateRef.current = (options, y = 0) => {
    setTooltipOptions(options);
    if (options && y !== undefined && y !== null) setCursorY(y);
  };

  if (!tooltipOptions) return null;

  return (
    <GanttToolTip
      yCoordinate={cursorY}
      title={tooltipOptions.name}
      startDate={tooltipOptions.start}
      endDate={tooltipOptions.end}
      color={tooltipOptions.styles?.backgroundColor}
      upperRightDisplay={tooltipOptions.tooltip?.upperRightDisplay}
      lowerRightDisplay={tooltipOptions.tooltip?.lowerRightDisplay}
    />
  );
};

const GanttChartSection = <T,>({
  scale,
  tasks,
  isEditMode,
  createChange,
  highlightedChange,
  onAddTaskPressed,
  highlightSubtaskComparator,
  highlightTaskComparator,
  toggleExpanded,
  expanded
}: GanttChartSectionProps<T>) => {
  const theme = useTheme();
  const treeContainerRef = useRef<HTMLDivElement>(null);
  const archerContainerRef = useRef<ArcherContainerRef>(null);

  const onToggle = useCallback(() => {
    archerContainerRef.current?.refreshScreen();
  }, []);

  useEffect(() => {
    const node = treeContainerRef.current;
    if (!node) return;

    let timeout: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      clearTimeout(timeout);
      timeout = setTimeout(onToggle, 250);
    });

    observer.observe(node);
    return () => {
      clearTimeout(timeout);
      observer.disconnect();
    };
  }, [onToggle]);

  const updateTooltip = useRef<(options: OnMouseOverOptions | undefined, y?: number) => void>(() => {});

  const handleOnMouseOver = useCallback(
    (e: React.MouseEvent, task: OnMouseOverOptions) => {
      if (!isEditMode) updateTooltip.current(task, e.clientY);
    },
    [isEditMode]
  );

  const handleOnMouseLeave = useCallback(() => {
    updateTooltip.current(undefined);
  }, []);

  const handleCreateProjectChange = useCallback(
    (change: GanttChange<T>) => {
      createChange(change);
      updateTooltip.current(undefined);
    },
    [createChange]
  );

  return (
    <ArcherContainer strokeColor={theme.palette.warning.main} ref={archerContainerRef}>
      <Box sx={{ width: 'fit-content' }}>
        <Box ref={treeContainerRef} sx={{ mt: '1rem', width: 'fit-content' }}>
          {tasks.map((task) => {
            return (
              <Box key={task.id} display="flex" alignItems="center">
                <GanttTaskBar
                  scale={scale}
                  task={task}
                  isEditMode={isEditMode}
                  createChange={handleCreateProjectChange}
                  handleOnMouseOver={handleOnMouseOver}
                  handleOnMouseLeave={handleOnMouseLeave}
                  onAddTaskPressed={onAddTaskPressed}
                  highlightedChange={highlightedChange}
                  highlightSubtaskComparator={highlightSubtaskComparator}
                  highlightTaskComparator={highlightTaskComparator}
                  onToggle={onToggle}
                  toggleExpanded={toggleExpanded}
                  isExpanded={expanded.has(task.id)}
                  expanded={expanded}
                />
              </Box>
            );
          })}
        </Box>
        <GanttTooltipLayer updateRef={updateTooltip} />
      </Box>
    </ArcherContainer>
  );
};

export default GanttChartSection;
