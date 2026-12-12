/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Box, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { useNow } from '../../../hooks/utils.hooks';
import BayDashboardWeather from './BayDashboardWeather';

// the time has no seconds, so update once a minute
const CLOCK_TICK_MS = 60 * 1000;

const textSx = { color: 'white', fontWeight: 700, fontSize: '2cqw', lineHeight: 1 };

/**
 * The top row of the TV.
 * The weather on the left, the date and time on the right,
 * in the TV's local time and location.
 */
const BayDashboardHeader: React.FC = () => {
  const now = dayjs(useNow(CLOCK_TICK_MS));

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '2cqw',
        mt: '-1cqw'
      }}
    >
      <BayDashboardWeather />
      {/* ml auto keeps the date and time on the right when the weather isn't shown */}
      <Box sx={{ display: 'flex', gap: '2cqw', flexShrink: 0, ml: 'auto' }}>
        <Typography sx={textSx}>{now.format('ddd MMM D')}</Typography>
        <Typography sx={textSx}>{now.format('h:mm A')}</Typography>
      </Box>
    </Box>
  );
};

export default BayDashboardHeader;
