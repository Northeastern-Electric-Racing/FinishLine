/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Stack, Typography } from '@mui/material';
import { BayDashboardWeatherCondition, PublicBayDashboardWeather } from 'shared';
import { useGetBayWeather } from '../../../hooks/bay-dashboard.hooks';
import { weatherConditionIcons } from './WeatherIcons';

const MAIN_FONT_SIZE = '2.4cqw';
const DETAIL_FONT_SIZE = '1.3cqw';

interface BayDashboardWeatherViewProps {
  weather: PublicBayDashboardWeather;
}

/**
 * A current weather condition icon, the current temp, and the feels-like temp smaller to its right.
 */
const BayDashboardWeatherView: React.FC<BayDashboardWeatherViewProps> = ({ weather }) => {
  // falls back to cloudy in the rare case the backend sends an unknown condition
  const { Icon, label } =
    weatherConditionIcons[weather.condition] ?? weatherConditionIcons[BayDashboardWeatherCondition.CLOUDY];

  return (
    <Stack direction="row" sx={{ alignItems: 'baseline', gap: '0.8cqw', color: 'white' }}>
      <Icon titleAccess={label} sx={{ fontSize: MAIN_FONT_SIZE, alignSelf: 'center' }} />
      <Typography sx={{ fontSize: MAIN_FONT_SIZE, fontWeight: 700, lineHeight: 1 }}>{weather.temperature}°</Typography>
      <Typography sx={{ fontSize: DETAIL_FONT_SIZE, lineHeight: 1, opacity: 0.8 }}>
        Feels like {weather.feelsLike}°
      </Typography>
    </Stack>
  );
};

/**
 * Weather at the bay, in the top left of the TV.
 * Weather isn't critical, so nothing shows while it loads or if it can't load.
 * A failed refetch keeps showing the last weather for up to 30 minutes.
 */
const BayDashboardWeather: React.FC = () => {
  const { data: weather, isLoading, isError, error } = useGetBayWeather();

  // display nothing while loading or on error w no previous weather
  if (isLoading) return null;
  if (isError && weather === undefined) {
    console.error('Failed to load weather:', error.message);
    return null;
  }
  if (weather === undefined) return null;

  return <BayDashboardWeatherView weather={weather} />;
};

export default BayDashboardWeather;
