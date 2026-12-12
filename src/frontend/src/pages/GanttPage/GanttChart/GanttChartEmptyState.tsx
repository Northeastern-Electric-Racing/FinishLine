import { Box, Button, Chip, Typography } from '@mui/material';

export interface GanttActiveFilter {
  label: string;
  value: string;
}

interface GanttChartEmptyStateProps {
  activeFilters: GanttActiveFilter[];
  onReset: () => void;
}

/**
 * Shown in place of the chart when there are no projects to show, so an empty chart isn't
 * mistaken for a page that failed to load. Lists the active filters, if any, with a way to reset them.
 */
const GanttChartEmptyState = ({ activeFilters, onReset }: GanttChartEmptyStateProps) => {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 2,
        py: 6,
        px: 2
      }}
    >
      {activeFilters.length > 0 ? (
        <>
          <Typography variant="h6" fontWeight={400}>
            No projects match the current filters
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Active filters:
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 1, maxWidth: '40rem' }}>
            {activeFilters.map((filter) => (
              <Chip key={`${filter.label}-${filter.value}`} size="small" label={`${filter.label}: ${filter.value}`} />
            ))}
          </Box>
          <Button variant="contained" onClick={onReset}>
            Reset Filters
          </Button>
        </>
      ) : (
        <Typography variant="h6" fontWeight={400}>
          No projects to show
        </Typography>
      )}
    </Box>
  );
};

export default GanttChartEmptyState;
