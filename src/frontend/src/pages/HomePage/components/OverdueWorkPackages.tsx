import React, { useState } from 'react';
import { Box, useTheme } from '@mui/material';
import LoadingIndicator from '../../../components/LoadingIndicator';
import ErrorPage from '../../ErrorPage';
import OverdueWorkPackagesView from './OverdueWorkPackageView';
import { useHomeScreenWorkPackages } from '../../../hooks/work-packages.hooks';
import { dateToMidnightUTC, WorkPackageSelection } from 'shared';

// Keeps loading/error states the same size as the loaded view so the layout doesn't jump.
const wrapperSx = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } as const;

const OverdueWorkPackages: React.FC = () => {
  const theme = useTheme();
  const [today] = useState(() => dateToMidnightUTC(new Date()));
  const {
    data: overdueWPs,
    isLoading,
    isError,
    error
  } = useHomeScreenWorkPackages(WorkPackageSelection.ALL, { endsBefore: today });

  // Error must be checked first: on failure `data` is undefined, which would otherwise show a spinner forever.
  if (isError)
    return (
      <Box sx={wrapperSx}>
        <ErrorPage error={error} message={error.message} />
      </Box>
    );
  if (isLoading || !overdueWPs)
    return (
      <Box sx={wrapperSx}>
        <LoadingIndicator />
      </Box>
    );

  return <OverdueWorkPackagesView theme={theme} workPackages={overdueWPs} />;
};

export default OverdueWorkPackages;
