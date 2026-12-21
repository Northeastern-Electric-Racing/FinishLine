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
const PREVIOUS_WEATHER_MAX_AGE_MS = 30 * 60 * 1000;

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
  const { data: weather, isLoading, isError, error, dataUpdatedAt } = useGetBayWeather();

  if (isError) console.error('Failed to load weather:', error.message);

  // display nothing while loading or if the first fetch failed
  if (isLoading || weather === undefined) return null;

  // after a failed refetch react-query still has the last weather, which keeps showing for 30 minutes after it arrived
  if (isError && Date.now() - dataUpdatedAt > PREVIOUS_WEATHER_MAX_AGE_MS) return null;

  return <BayDashboardWeatherView weather={weather} />;
};

export default BayDashboardWeather;
