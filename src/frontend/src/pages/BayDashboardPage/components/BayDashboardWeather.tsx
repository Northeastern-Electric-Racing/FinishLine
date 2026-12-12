/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { CircularProgress, Stack, Typography } from '@mui/material';
import { ErrorOutline } from '@mui/icons-material';
import { PublicBayDashboardWeather } from 'shared';
import { useGetBayWeather } from '../../../hooks/bay-dashboard.hooks';

const MAIN_FONT_SIZE = '2.4cqw';
const DETAIL_FONT_SIZE = '1.3cqw';

interface BayDashboardWeatherViewProps {
  weather?: PublicBayDashboardWeather;
  isLoading?: boolean;
  isError?: boolean;
}

/**
 * The current temp, with feels-like temp smaller to its right.
 */
const BayDashboardWeatherView: React.FC<BayDashboardWeatherViewProps> = ({ weather, isLoading, isError }) => {
  if (isError) {
    return (
      <Stack direction="row" sx={{ alignItems: 'center', gap: '0.6cqw', color: 'white' }}>
        <ErrorOutline sx={{ fontSize: MAIN_FONT_SIZE, color: '#ef4244' }} />
        <Typography sx={{ fontSize: DETAIL_FONT_SIZE, opacity: 0.8 }}>Couldn't load weather</Typography>
      </Stack>
    );
  }

  if (isLoading || !weather) {
    return <CircularProgress size={MAIN_FONT_SIZE} color="primary" />;
  }

  return (
    <Stack direction="row" sx={{ alignItems: 'baseline', gap: '0.8cqw', color: 'white' }}>
      <Typography sx={{ fontSize: MAIN_FONT_SIZE, fontWeight: 700, lineHeight: 1 }}>{weather.temperature}°</Typography>
      <Typography sx={{ fontSize: DETAIL_FONT_SIZE, lineHeight: 1, opacity: 0.8 }}>
        Feels like {weather.feelsLike}°
      </Typography>
    </Stack>
  );
};

/**
 * Weather at the bay, in the top left of the TV.
 */
const BayDashboardWeather: React.FC = () => {
  const { data: weather, isLoading, isError } = useGetBayWeather();
  return <BayDashboardWeatherView weather={weather} isLoading={isLoading} isError={isError && weather === undefined} />;
};

export default BayDashboardWeather;
