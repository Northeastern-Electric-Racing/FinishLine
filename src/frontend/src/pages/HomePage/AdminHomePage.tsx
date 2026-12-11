/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Typography, Box } from '@mui/material';
import PageLayout, { PAGE_GRID_HEIGHT } from '../../components/PageLayout';
import { AuthenticatedUser } from 'shared';
import WorkPackagesSelectionView from './components/WorkPackagesSelectionView';
import ChangeRequestsToReview from './components/ChangeRequestsToReview';
import OverdueWorkPackages from './components/OverdueWorkPackages';

interface AdminHomePageProps {
  user: AuthenticatedUser;
}

// Shared sizing for both bottom-row columns: zero flex-basis so width is split by
// grow ratio (not content), and minWidth/minHeight 0 so content can't force the column larger.
const columnSx = {
  flex: { xs: 'none', md: '1 1 0' },
  height: { xs: '70vh', md: 'auto' },
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden'
} as const;

const AdminHomePage = ({ user }: AdminHomePageProps) => {
  return (
    <PageLayout title="Home" hidePageTitle>
      <Typography variant="h3" marginLeft="auto" sx={{ marginTop: 2, textAlign: 'center', pt: 3, padding: 0 }}>
        Welcome, {user.firstName}!
      </Typography>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          height: { xs: 'auto', md: `${PAGE_GRID_HEIGHT}vh` },
          gap: 2,
          mt: 1
        }}
      >
        <Box display="flex" flexDirection="column" flexShrink={0}>
          <ChangeRequestsToReview />
        </Box>
        <Box
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            gap: 2,
            flex: 1,
            minHeight: 0
          }}
        >
          <Box sx={columnSx}>
            <WorkPackagesSelectionView />
          </Box>
          <Box sx={columnSx}>
            <OverdueWorkPackages />
          </Box>
        </Box>
      </Box>
    </PageLayout>
  );
};

export default AdminHomePage;
