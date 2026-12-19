import { useState } from 'react';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import { EXEC_SUMMARY_BACKGROUND, seasonLabel } from '../utils/exec-summary.utils';
import { useGetAllExecutiveSummaries } from '../hooks/exec-summaries.hooks';
import { useAllTeamTypes } from '../hooks/team-types.hooks';
import ExecutiveSummaryBudgetDonutPanel from './ExecutiveSummaryBudgetDonutPanel';
import ExecutiveSummaryBudgetRankedLists from './ExecutiveSummaryBudgetRankedLists';
import ErrorPage from '../pages/ErrorPage';
import LoadingIndicator from './LoadingIndicator';

const ALL_GROUPS = 'all';
const RED = '#ef4345';

const dropdownSx = {
  backgroundColor: RED,
  color: 'white',
  fontSize: 18,
  borderRadius: '3px',
  '& .MuiSelect-select': { py: 0.75, pl: 1.5 },
  '& .MuiSvgIcon-root': { color: 'white' },
  '& fieldset': { border: 'none' }
};

interface ExecutiveSummaryBudgetModalProps {
  open: boolean;
  onHide: () => void;
  initialExecutiveSummaryId: string;
}

const ExecutiveSummaryBudgetModal: React.FC<ExecutiveSummaryBudgetModalProps> = ({
  open,
  onHide,
  initialExecutiveSummaryId
}) => {
  const [executiveSummaryId, setExecutiveSummaryId] = useState<string>(initialExecutiveSummaryId);
  const [teamTypeId, setTeamTypeId] = useState<string>(ALL_GROUPS);
  const { data: allSummaries, isLoading, isError, error } = useGetAllExecutiveSummaries();
  const {
    data: teamTypes = [],
    isLoading: teamTypesLoading,
    isError: teamTypesIsError,
    error: teamTypesError
  } = useAllTeamTypes();

  const summaries = (allSummaries ?? []).filter((summary) => !summary.dateDeleted);
  const selectedSummary = summaries.find((s) => s.executiveSummaryId === executiveSummaryId);

  const title = selectedSummary ? `${selectedSummary.car.name} Budget` : '';

  const renderBody = () => {
    if (isError) return <ErrorPage message={error?.message} />;
    if (teamTypesIsError) return <ErrorPage message={teamTypesError?.message} />;
    if (isLoading || teamTypesLoading) return <LoadingIndicator />;
    const selectedTeamTypeId = teamTypeId === ALL_GROUPS ? undefined : teamTypeId;
    return (
      <Box>
        <Tabs
          value={teamTypeId}
          onChange={(_, value) => setTeamTypeId(value)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{
            mb: 4,
            borderBottom: '1px solid #808080',
            width: 'fit-content',
            maxWidth: '100%',
            '& .MuiTab-root': { color: 'white', fontSize: 18, textTransform: 'none', px: 4 },
            '& .MuiTab-root.Mui-selected': { color: RED },
            '& .MuiTabs-indicator': { backgroundColor: RED }
          }}
        >
          <Tab label="All Groups" value={ALL_GROUPS} />
          {teamTypes.map((teamType) => (
            <Tab key={teamType.teamTypeId} label={teamType.name} value={teamType.teamTypeId} />
          ))}
        </Tabs>
        <Box display="flex" flexWrap="wrap" gap={4}>
          <Box flex="1 1 300px" minWidth={0}>
            <ExecutiveSummaryBudgetDonutPanel executiveSummaryId={executiveSummaryId} teamTypeId={selectedTeamTypeId} />
          </Box>
          <Divider orientation="vertical" flexItem sx={{ borderColor: '#505050', display: { xs: 'none', md: 'block' } }} />
          <Box flex="1.5 1 400px" minWidth={0}>
            <ExecutiveSummaryBudgetRankedLists executiveSummaryId={executiveSummaryId} teamTypeId={selectedTeamTypeId} />
          </Box>
        </Box>
      </Box>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onHide}
      aria-labelledby="executive-summary-budget-title"
      maxWidth={false}
      fullWidth
      PaperProps={{
        sx: {
          maxWidth: 1200,
          height: 'min(760px, 90vh)',
          overflowY: 'auto',
          backgroundColor: EXEC_SUMMARY_BACKGROUND,
          backgroundImage: 'none',
          color: 'white',
          borderRadius: '10px',
          border: '2px solid rgba(255, 255, 255, 0.35)',
          p: 4
        }
      }}
    >
      <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={2} mb={3}>
        <Typography
          id="executive-summary-budget-title"
          component="h2"
          fontSize={36}
          fontWeight={700}
          lineHeight={1.2}
          noWrap
          minWidth={0}
        >
          {title}
        </Typography>
        <Box display="flex" gap={1} alignItems="flex-start" flexShrink={0}>
          <Select
            size="small"
            value={selectedSummary ? executiveSummaryId : ''}
            onChange={(e) => setExecutiveSummaryId(e.target.value)}
            inputProps={{ 'aria-label': 'Season' }}
            sx={dropdownSx}
          >
            {summaries.map((summary) => (
              <MenuItem key={summary.executiveSummaryId} value={summary.executiveSummaryId}>
                {seasonLabel(summary)}
              </MenuItem>
            ))}
          </Select>
          <IconButton aria-label="close" size="small" onClick={onHide} sx={{ color: 'white', p: 0.25 }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>
      {renderBody()}
    </Dialog>
  );
};

export default ExecutiveSummaryBudgetModal;
