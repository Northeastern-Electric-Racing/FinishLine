/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { useState } from 'react';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import EditIcon from '@mui/icons-material/Edit';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import { useHistory } from 'react-router-dom';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { isAdmin, RecruitmentCycle, Term } from 'shared';
import { useCurrentUser } from '../hooks/users.hooks';
import { routes } from '../utils/routes';
import { EXEC_SUMMARY_BACKGROUND } from '../utils/exec-summary.utils';
import { displayEnum } from '../utils/pipes';
import RecruitmentMembershipModal from './RecruitmentMembershipModal';

interface RecruitmentMembershipProps {
  executiveSummaryId: string;
  recruitmentCycles: RecruitmentCycle[];
}

const TERMS: Term[] = [Term.FALL, Term.SPRING];

const NEW_MEMBERS_COLOR = '#8e3c2d';
const RETURNING_MEMBERS_COLOR = '#ef4345';

// Distinguishes "not filled out yet" (undefined) from an actual 0, matching the N/A
// convention already used in CompetitionPerformanceSection.
const formatStat = (value?: number): string => (value === undefined ? 'N/A' : `${value}`);

interface StatBlockProps {
  value: string;
  label: string;
}

const StatBlock: React.FC<StatBlockProps> = ({ value, label }) => (
  <Box textAlign="center">
    <Typography variant="h5" fontWeight="bold">
      {value}
    </Typography>
    <Typography variant="body2" fontWeight="bold">
      {label}
    </Typography>
  </Box>
);

const RecruitmentMembership: React.FC<RecruitmentMembershipProps> = ({ executiveSummaryId, recruitmentCycles }) => {
  const [tabValue, setTabValue] = useState<number>(0);
  const [showModal, setShowModal] = useState<boolean>(false);
  const user = useCurrentUser();
  const history = useHistory();
  const canEdit = isAdmin(user.role) || !!user.isOperations;

  const selectedTerm = TERMS[tabValue];
  const cycle = recruitmentCycles.find((c) => c.term === selectedTerm);

  // the edit page creates the term's cycle on save if this executive summary doesn't have one yet
  const goToEdit = () =>
    history.push(
      routes.EXECUTIVE_SUMMARIES_EDIT_RECRUITMENT_CYCLE.replace(':executiveSummaryId', executiveSummaryId).replace(
        ':term',
        selectedTerm
      )
    );

  const chartData =
    cycle?.divisionCounts.map((divisionCount) => ({
      name: divisionCount.teamType.name,
      newMembers: divisionCount.newMembers ?? 0,
      returningMembers: divisionCount.returningMembers ?? 0
    })) ?? [];

  return (
    <Card
      sx={{
        borderRadius: 5,
        backgroundColor: EXEC_SUMMARY_BACKGROUND,
        color: 'white',
        p: 0,
        width: '100%',
        overflowY: 'auto'
      }}
    >
      <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Box display="flex" alignItems="center" justifyContent="center" gap={1} mb={1}>
          <Typography variant="h5" fontWeight="bold">
            Recruitment &amp; Membership
          </Typography>
          <IconButton
            aria-label="Open recruitment and membership details"
            size="small"
            sx={{ color: 'white' }}
            onClick={() => setShowModal(true)}
          >
            <OpenInFullIcon fontSize="small" />
          </IconButton>
          {canEdit && (
            <IconButton aria-label="Edit recruitment cycle" size="small" sx={{ color: 'white' }} onClick={goToEdit}>
              <EditIcon fontSize="small" />
            </IconButton>
          )}
        </Box>

        <Box display="flex" justifyContent="center" mb={2}>
          <Tabs
            value={tabValue}
            onChange={(_event, newValue: number) => setTabValue(newValue)}
            aria-label="recruitment-membership-term-tabs"
            sx={{
              '& .MuiTab-root': { color: 'white', fontWeight: 'bold' },
              '& .MuiTab-root.Mui-selected': { color: '#ef4345' },
              '& .MuiTabs-indicator': { backgroundColor: '#ef4345' }
            }}
          >
            {TERMS.map((term, idx) => (
              <Tab label={displayEnum(term)} value={idx} key={term} />
            ))}
          </Tabs>
        </Box>

        {!cycle ? (
          <Typography textAlign="center">No recruitment data available for {displayEnum(selectedTerm)}.</Typography>
        ) : (
          <Box display="flex" flexWrap="wrap" justifyContent="center" gap={3}>
            <Box flex="0 0 220px">
              <Typography variant="h5" fontWeight="bold" textAlign="center" sx={{ textDecoration: 'underline', mb: 2 }}>
                Recruitment Stats
              </Typography>
              <Box display="grid" gridTemplateColumns="1fr 1fr" rowGap={2} columnGap={2} justifyItems="center">
                <StatBlock value={formatStat(cycle.eventsHeld)} label="Events" />
                <StatBlock value={formatStat(cycle.signUps)} label="Sign-Ups" />
                <StatBlock value={formatStat(cycle.onboarded)} label="Onboarded" />
                <StatBlock value={formatStat(cycle.activeMembers)} label="Active" />
              </Box>
            </Box>

            <Box flex="1 1 260px" minWidth={260}>
              <Typography variant="h5" fontWeight="bold" textAlign="center" sx={{ textDecoration: 'underline', mb: 1 }}>
                Total Active Members By Division
              </Typography>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#3a3a3a" vertical={false} />
                  <XAxis dataKey="name" stroke="white" tick={{ fill: 'white', fontSize: 12 }} />
                  <YAxis stroke="white" tick={{ fill: 'white', fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#333',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '6px'
                    }}
                    itemStyle={{ color: '#fff' }}
                  />
                  <Legend wrapperStyle={{ color: 'white' }} />
                  <Bar
                    dataKey="returningMembers"
                    stackId="division"
                    fill={RETURNING_MEMBERS_COLOR}
                    name="Returning Members"
                  />
                  <Bar dataKey="newMembers" stackId="division" fill={NEW_MEMBERS_COLOR} name="New Members" />
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </Box>
        )}
      </CardContent>
      {showModal && (
        <RecruitmentMembershipModal
          open={showModal}
          onHide={() => setShowModal(false)}
          initialExecutiveSummaryId={executiveSummaryId}
        />
      )}
    </Card>
  );
};

export default RecruitmentMembership;
