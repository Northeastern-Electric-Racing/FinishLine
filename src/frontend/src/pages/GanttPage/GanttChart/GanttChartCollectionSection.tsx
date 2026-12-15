import { Edit } from '@mui/icons-material';
import { Box, Chip, IconButton, Typography, useTheme } from '@mui/material';
import GanttChartSection from './GanttChartSection';
import { GanttCollection, GanttScale } from '../../../utils/gantt.utils';
import { useState } from 'react';
import { GanttEditability } from './GanttChart';

const ignore = () => {};

const ignoreBool = () => false;

interface GanttChartCollectionSectionProps<E, T> {
  scale: GanttScale;
  collection: GanttCollection<E, T>;
  editability?: GanttEditability<E, T>;
  toggleExpanded: (id: string) => void;
  expanded: Set<string>;
}

const GanttChartCollectionSection = <E, T>({
  scale,
  collection,
  editability,
  toggleExpanded,
  expanded
}: GanttChartCollectionSectionProps<E, T>) => {
  const theme = useTheme();
  const [isEditMode, setIsEditMode] = useState(false);
  // a read-only chart (e.g. the retrospective view) never shows edit mode, even if this section was editing before
  const isEditing = isEditMode && !!editability;

  const collectionSectionBackgroundStyle = {
    mt: 1,
    py: 1,
    background: isEditing ? theme.palette.divider : 'transparent',
    borderRadius: '0.25rem',
    width: 'fit-content'
  };

  const collectionDescriptionContainerStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: 2,
    mb: '-15px',
    pl: 2,
    position: 'sticky',
    left: 0,
    width: 'fit-content',
    height: '30px'
  };

  const handleSave = () => {
    editability?.onSavePressed();
    setIsEditMode(false);
  };

  const handleCancel = () => {
    setIsEditMode(false);
    editability?.onCancelChanges(collection);
  };

  const handleEdit = () => {
    editability?.onEditPressed(collection);

    setIsEditMode(true);
  };

  return collection.tasks.length > 0 ? (
    <Box sx={collectionSectionBackgroundStyle}>
      <Box sx={collectionDescriptionContainerStyle}>
        <Typography variant="h6" fontWeight={400}>
          {collection.title}
        </Typography>
        {editability && (
          <>
            {isEditing ? (
              <Box display={'flex'} alignItems="center">
                <Chip label="Save" onClick={handleSave} sx={{ marginRight: '10px' }} />
                <Chip label="Cancel" onClick={handleCancel} sx={{ marginRight: '10px' }} />
                <Chip label={editability.createTaskTitle} onClick={() => editability.onNewTaskPressed(collection)} />
              </Box>
            ) : (
              <IconButton onClick={handleEdit}>
                <Edit />
              </IconButton>
            )}
          </>
        )}
      </Box>
      <Box key={collection.id} sx={{ my: 0, width: 'fit-content', pl: 2 }}>
        <GanttChartSection
          scale={scale}
          isEditMode={isEditing}
          createChange={editability?.onCreateChange ?? ignore}
          highlightedChange={editability?.highlightedChange}
          tasks={collection.tasks}
          onAddTaskPressed={editability?.onNewSubTaskPressed ?? ignore}
          highlightSubtaskComparator={editability?.highlightSubtaskComparator ?? ignoreBool}
          highlightTaskComparator={editability?.highlightTaskComparator ?? ignoreBool}
          toggleExpanded={toggleExpanded}
          expanded={expanded}
        />
      </Box>
    </Box>
  ) : null;
};

export default GanttChartCollectionSection;
