import { useState } from 'react';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import Typography from '@mui/material/Typography';
import { MembershipSummary } from 'shared';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import { EXEC_SUMMARY_BACKGROUND, seasonLabel } from '../utils/exec-summary.utils';
import {
  useGetAllExecutiveSummaries,
  useGetNewMemberSignUpEvents,
  useMembershipSummary,
  useTeamAttendance
} from '../hooks/exec-summaries.hooks';
import { useAllTeamTypes } from '../hooks/team-types.hooks';
import ErrorPage from '../pages/ErrorPage';
import LoadingIndicator from './LoadingIndicator';
import CumulativeSignUpsChart from './CumulativeSignUpsChart';
import TeamAttendanceChart from './TeamAttendanceChart';

const OVERALL = 'overall';
const RED = '#ef4345';
const BODY_FONT = 'Lato, sans-serif';

const dropdownSx = {
  backgroundColor: RED,
  color: 'white',
  fontSize: 18,
  borderRadius: '3px',
  '& .MuiSelect-select': { py: 0.75, pl: 1.5 },
  '& .MuiSvgIcon-root': { color: 'white' },
  '& fieldset': { border: 'none' }
};

const headingSx = { fontWeight: 400, textDecoration: 'underline' };

interface RecruitmentMembershipModalProps {
  open: boolean;
  onHide: () => void;
  // the executive summary that is selected when the modal opens
  initialExecutiveSummaryId: string;
}

const formatStat = (value?: number): string => (value === undefined ? 'N/A' : `${value}`);

interface StatBlockProps {
  value: string;
  label: string;
  subtitle?: string;
  // 2 rows or fewer gets the larger text, 3 or more rows gets the smaller text so everything still fits
  large: boolean;
}

const StatBlock: React.FC<StatBlockProps> = ({ value, label, subtitle, large }) => (
  // three per row; a row with fewer than three stats is centered by the parent's flex layout
  <Box textAlign="center" flex="0 0 33.333%" px={1} boxSizing="border-box">
    <Typography fontSize={large ? 40 : 34} lineHeight={1.1}>
      {value}
    </Typography>
    <Typography fontSize={large ? 26 : 20} lineHeight={1.3}>
      {label}
    </Typography>
    {subtitle && <Typography fontSize={11}>{subtitle}</Typography>}
  </Box>
);

const RETAINED_SUBTITLE = '(3+ Semesters on NER)';
const STATS_PER_ROW = 3;
const MAX_LARGE_ROWS = 2;

interface Stat {
  key: string;
  value: string;
  label: string;
  subtitle?: string;
}

const MetricsGrid: React.FC<{ metrics: MembershipSummary; isOverall: boolean }> = ({ metrics, isOverall }) => {
  const retained: Stat = {
    key: 'retained',
    value: formatStat(metrics.retainedMembers),
    label: 'Retained Members',
    subtitle: RETAINED_SUBTITLE
  };
  const stats: Stat[] = isOverall
    ? [
        { key: 'events', value: formatStat(metrics.eventsHeld), label: 'Events' },
        { key: 'signUps', value: formatStat(metrics.signUps), label: 'Sign-Ups' },
        { key: 'onboarded', value: formatStat(metrics.onboarded), label: 'Onboarded' },
        { key: 'active', value: formatStat(metrics.activeMembers), label: 'Active Members' },
        { key: 'activeNew', value: formatStat(metrics.activeNewMembers), label: 'Active New Members' },
        retained
      ]
    : [
        { key: 'attendees', value: formatStat(metrics.averageAttendees), label: 'Average Attendees' },
        retained,
        ...(metrics.subteams ?? []).map((subteam) => ({
          key: subteam.teamName,
          value: formatStat(subteam.activeMembers),
          label: `${subteam.teamName} Active Members`
        }))
      ];

  const large = Math.ceil(stats.length / STATS_PER_ROW) <= MAX_LARGE_ROWS;

  return (
    <Box display="flex" flexWrap="wrap" justifyContent="center" rowGap={4} alignItems="flex-start">
      {stats.map(({ key, ...stat }) => (
        <StatBlock key={key} large={large} {...stat} />
      ))}
    </Box>
  );
};

/**
 * Renders notes as a bulleted list. Lines starting with "-", "*" or "•" are bullets and leading indentation
 * (2 spaces or a tab per level) nests them.
 */
const NotesList: React.FC<{ notes?: string }> = ({ notes }) => {
  const lines = (notes ?? '').split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0) return <Typography fontFamily={BODY_FONT}>N/A</Typography>;

  const items = lines.map((line) => {
    const indent = (line.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '  ').length;
    return { depth: Math.floor(indent / 2), text: line.trim().replace(/^[-*•]\s*/, '') };
  });

  return (
    <Box component="ul" sx={{ m: 0, pl: 3, fontFamily: BODY_FONT, fontSize: 15 }}>
      {items.map((item, idx) => (
        <Box component="li" key={idx} sx={{ ml: item.depth * 3, listStyleType: item.depth > 0 ? 'circle' : 'disc' }}>
          {item.text}
        </Box>
      ))}
    </Box>
  );
};

const RecruitmentMembershipModal: React.FC<RecruitmentMembershipModalProps> = ({
  open,
  onHide,
  initialExecutiveSummaryId
}) => {
  const [executiveSummaryId, setExecutiveSummaryId] = useState<string>(initialExecutiveSummaryId);
  const [teamTypeId, setTeamTypeId] = useState<string | undefined>(undefined);

  const {
    data: allSummaries,
    isLoading: summariesLoading,
    isError: summariesIsError,
    error: summariesError
  } = useGetAllExecutiveSummaries();
  const {
    data: teamTypes = [],
    isLoading: teamTypesLoading,
    isError: teamTypesIsError,
    error: teamTypesError
  } = useAllTeamTypes();
  const {
    data: metrics,
    isLoading: metricsLoading,
    isError: metricsIsError,
    error: metricsError
  } = useMembershipSummary(executiveSummaryId, teamTypeId);

  const {
    data: signUpEvents = [],
    isLoading: eventsLoading,
    isError: eventsIsError,
    error: eventsError
  } = useGetNewMemberSignUpEvents();

  const {
    data: attendance = [],
    isLoading: attendanceLoading,
    isError: attendanceIsError,
    error: attendanceError
  } = useTeamAttendance(executiveSummaryId, teamTypeId);

  const summaries = (allSummaries ?? []).filter((summary) => !summary.dateDeleted);
  const selectedSummary = summaries.find((s) => s.executiveSummaryId === executiveSummaryId);
  const selectedTeamType = teamTypes.find((t) => t.teamTypeId === teamTypeId);

  const title = !selectedSummary
    ? ''
    : selectedTeamType
      ? `${seasonLabel(selectedSummary)} ${selectedTeamType.name} Membership`
      : `NER ${seasonLabel(selectedSummary)} Recruitment & Membership`;

  const seasonOptions = summaries.map((summary) => ({
    value: summary.executiveSummaryId,
    label: seasonLabel(summary)
  }));

  const dropdowns = (
    <Box display="flex" gap={1} alignItems="flex-start" flexShrink={0}>
      <Select
        size="small"
        value={selectedSummary ? executiveSummaryId : ''}
        onChange={(e) => setExecutiveSummaryId(e.target.value)}
        inputProps={{ 'aria-label': 'Season' }}
        sx={dropdownSx}
      >
        {seasonOptions.map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {option.label}
          </MenuItem>
        ))}
      </Select>
      <Select
        size="small"
        value={teamTypeId ?? OVERALL}
        onChange={(e) => setTeamTypeId(e.target.value === OVERALL ? undefined : e.target.value)}
        inputProps={{ 'aria-label': 'Team type' }}
        sx={dropdownSx}
      >
        <MenuItem value={OVERALL}>Overall</MenuItem>
        {teamTypes.map((teamType) => (
          <MenuItem key={teamType.teamTypeId} value={teamType.teamTypeId}>
            {teamType.name}
          </MenuItem>
        ))}
      </Select>
      <IconButton aria-label="close" size="small" onClick={onHide} sx={{ color: 'white', p: 0.25 }}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </Box>
  );

  const renderBody = () => {
    if (summariesIsError) return <ErrorPage message={summariesError?.message} />;
    if (teamTypesIsError) return <ErrorPage message={teamTypesError?.message} />;
    if (metricsIsError) return <ErrorPage message={metricsError?.message} />;
    if (eventsIsError) return <ErrorPage message={eventsError?.message} />;
    if (attendanceIsError) return <ErrorPage message={attendanceError?.message} />;
    if (attendanceLoading && teamTypeId) return <LoadingIndicator />;
    if (eventsLoading || summariesLoading || teamTypesLoading || metricsLoading || !metrics) return <LoadingIndicator />;

    return (
      <Box display="flex" flexWrap="wrap" gap={6}>
        <Box flex="1 1 420px" minWidth={0}>
          <Typography variant="h4" sx={{ ...headingSx, mb: 3 }}>
            Key Metrics
          </Typography>
          <MetricsGrid metrics={metrics} isOverall={!teamTypeId} />
          <Typography variant="h4" sx={{ ...headingSx, mt: 5, mb: 2 }}>
            Notes
          </Typography>
          <NotesList notes={selectedSummary?.recruitmentNotes} />
        </Box>
        <Box flex="1.2 1 420px" minWidth={0}>
          {teamTypeId && selectedTeamType ? (
            <TeamAttendanceChart teamTypeName={selectedTeamType.name} series={attendance} />
          ) : (
            selectedSummary && <CumulativeSignUpsChart events={signUpEvents} executiveSummary={selectedSummary} />
          )}
        </Box>
      </Box>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onHide}
      maxWidth={false}
      fullWidth
      PaperProps={{
        sx: {
          maxWidth: 1200,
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
        <Typography fontSize={36} fontWeight={700} lineHeight={1.2} noWrap minWidth={0}>
          {title}
        </Typography>
        {dropdowns}
      </Box>
      {renderBody()}
    </Dialog>
  );
};

export default RecruitmentMembershipModal;
