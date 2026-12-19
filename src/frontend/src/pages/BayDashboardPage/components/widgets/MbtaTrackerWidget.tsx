/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Box, CircularProgress, Stack, Typography } from '@mui/material';
import { ErrorOutline, WarningAmber } from '@mui/icons-material';
import { MbtaLineStatus, PublicBayDashboardMbtaTrains } from 'shared';
import NERWidget from '../../../../components/NERWidget';
import { useGetMbtaNextTrains } from '../../../../hooks/bay-dashboard.hooks';
import { useNow } from '../../../../hooks/utils.hooks';
import { BayDashboardWidgetProps } from '../../../../utils/bay-dashboard.utils';

interface LineInfo {
  station: string;
  color: string;
  inboundDestination: string;
  outboundDestination: string;
}

const GREEN_LINE: LineInfo = {
  station: 'Northeastern University',
  color: '#1FA153',
  inboundDestination: 'Medford/Tufts',
  outboundDestination: 'Heath Street'
};

const ORANGE_LINE: LineInfo = {
  station: 'Ruggles',
  color: '#ED8B00',
  inboundDestination: 'Oak Grove',
  outboundDestination: 'Forest Hills'
};

const TIME_ROW_HEIGHT = '9cqw';

// refreshes are every 10s, so 60s is ~5 missed in a row
const STALE_AFTER_MS = 60 * 1000;
const EXPIRED_AFTER_MS = 5 * 60 * 1000;

const MAX_MINUTES = 99; // just in case MBTA API is misbehaving
const FLASH_SECONDS = 3;
const UNKNOWN_AFTER_NOW_SECONDS = 60; // NOW status shouldn't realistically last more than 1 minute
const flashSx = {
  animation: 'mbtaMinuteFlash 1s ease-in-out infinite',
  '@keyframes mbtaMinuteFlash': {
    '0%, 100%': { opacity: 1 },
    '50%': { opacity: 0.25 }
  }
};

/**
 * Counts one direction's seconds down by how long ago the MBTA response arrived, so the TV ticks between the 10 sec refreshes.
 * Negative once the train should have left, to calculate how long it's been stuck at "Now"
 */
const countDown = (direction: { seconds: number | null }, elapsedSeconds: number) => ({
  seconds: direction.seconds === null ? null : direction.seconds - elapsedSeconds
});

const countDownLine = (status: MbtaLineStatus, elapsedSeconds: number): MbtaLineStatus => ({
  inbound: countDown(status.inbound, elapsedSeconds),
  outbound: countDown(status.outbound, elapsedSeconds),
  alert: status.alert
});

/**
 * The widget's "T Tracker" title, with the MBTA "T" symbol (a T in a ringed circle) as the T.
 */
const TrackerTitle: React.FC<{ isStale: boolean; minutesSinceUpdate: number }> = ({ isStale, minutesSinceUpdate }) => (
  <Stack direction="row" sx={{ alignItems: 'center', gap: '1.2cqw', mt: '-1.5cqw' }}>
    <Box
      component="svg"
      viewBox="0 0 100 100"
      role="img"
      aria-label="MBTA"
      sx={{ width: '4.2cqw', height: '4.2cqw', flexShrink: 0 }}
    >
      <circle cx="50" cy="50" r="50" fill="white" />
      <circle cx="50" cy="50" r="40" fill="none" stroke="black" strokeWidth="8" />
      <path d="M28 30h44v13H57v33H43V43H28z" fill="black" />
    </Box>
    <Typography variant="h6" sx={{ fontSize: '4cqw', fontWeight: '100', color: 'white', lineHeight: 1.2 }}>
      Tracker
    </Typography>
    {isStale && (
      <Stack
        direction="row"
        sx={{ alignItems: 'center', gap: '0.6cqw', ml: 'auto', mt: '-1cqw', color: 'white', opacity: 0.8 }}
      >
        <WarningAmber sx={{ fontSize: '2cqw' }} />
        <Typography noWrap sx={{ fontSize: '1.6cqw' }}>
          Last synced {minutesSinceUpdate} min ago
        </Typography>
      </Stack>
    )}
  </Stack>
);

const DirectionTime: React.FC<{ destination: string; seconds: number | null; color: string }> = ({
  destination,
  seconds,
  color
}) => {
  const isUnknown = seconds !== null && seconds <= -UNKNOWN_AFTER_NOW_SECONDS; // minute past "NOW" without fresh data
  // capped at 2 digits; stays at 0 ("Now") until it becomes unknown
  const minutes = seconds === null || isUnknown ? null : Math.min(Math.max(0, Math.floor(seconds / 60)), MAX_MINUTES);
  // 4 minutes flashes at 4:02, 4:01 and 4:00, and then shows 3
  const isAboutToDrop =
    seconds !== null && seconds >= 60 && seconds < (MAX_MINUTES + 1) * 60 && seconds % 60 < FLASH_SECONDS;

  return (
    <Stack sx={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
      <Stack sx={{ maxWidth: '100%' }}>
        <Typography noWrap sx={{ fontSize: '2.1cqw', lineHeight: 1.2 }}>
          {destination}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '0.8cqw', height: TIME_ROW_HEIGHT }}>
          {isUnknown ? (
            <Typography
              sx={{
                fontSize: TIME_ROW_HEIGHT,
                fontWeight: 'bold',
                lineHeight: TIME_ROW_HEIGHT,
                color,
                flex: 1,
                textAlign: 'center'
              }}
            >
              ?
            </Typography>
          ) : minutes === null ? (
            <Typography sx={{ fontSize: '2.8cqw', lineHeight: TIME_ROW_HEIGHT, opacity: 0.6 }}>No trains</Typography>
          ) : minutes === 0 ? (
            <Typography sx={{ fontSize: '6cqw', fontWeight: 'bold', lineHeight: TIME_ROW_HEIGHT, color }}>Now</Typography>
          ) : (
            <>
              <Typography
                sx={{
                  fontSize: TIME_ROW_HEIGHT,
                  fontWeight: 'bold',
                  lineHeight: TIME_ROW_HEIGHT,
                  color,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  ...(isAboutToDrop && flashSx)
                }}
              >
                {minutes}
              </Typography>
              <Typography sx={{ fontSize: '2.1cqw' }}>
                {minutes >= 10 ? 'Min' : minutes === 1 ? 'Minute' : 'Minutes'}
              </Typography>
            </>
          )}
        </Box>
      </Stack>
    </Stack>
  );
};

/**
 * A line's inbound and outbound times, with MBTA's alert underneath when service is disrupted.
 */
const LineTimes: React.FC<{ line: LineInfo; status: MbtaLineStatus }> = ({ line, status }) => (
  <Stack sx={{ width: '100%', gap: '1.2cqw' }}>
    <Stack direction="row" sx={{ gap: '3cqw' }}>
      <DirectionTime destination={line.inboundDestination} seconds={status.inbound.seconds} color={line.color} />
      <DirectionTime destination={line.outboundDestination} seconds={status.outbound.seconds} color={line.color} />
    </Stack>
    <Stack
      direction="row"
      aria-hidden={!status.alert}
      sx={{ alignItems: 'center', gap: '0.8cqw', minWidth: 0, visibility: status.alert ? 'visible' : 'hidden' }}
    >
      <WarningAmber sx={{ fontSize: '2cqw', color: line.color, flexShrink: 0 }} />
      {/* max one line alerts cut off with "…" */}
      <Typography noWrap sx={{ fontSize: '1.3cqw', lineHeight: 1.25 }}>
        {status.alert?.message}
      </Typography>
    </Stack>
  </Stack>
);

/**
 * One line's station name right under the title, its times centered in the space below.
 * The station name is in the line's color, so it doubles as the line label.
 */
const LineColumn: React.FC<{ line: LineInfo; status: MbtaLineStatus }> = ({ line, status }) => (
  <Stack sx={{ height: '100%', color: 'white', minWidth: 0 }}>
    <Typography noWrap sx={{ fontSize: '3cqw', fontWeight: 'bold', lineHeight: 1.2, color: line.color, mb: '1.2cqw' }}>
      {line.station}
    </Typography>

    <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', minHeight: 0 }}>
      <LineTimes line={line} status={status} />
    </Box>
  </Stack>
);

interface MbtaTrackerWidgetViewProps {
  trains?: PublicBayDashboardMbtaTrains;
  elapsedSeconds: number; // seconds since the trains were fetched
  isLoading?: boolean;
  isError?: boolean;
  error?: Error | null;
}

/**
 * The next Green Line train at Northeastern University and Orange Line train at Ruggles, in both directions.
 * A line with a service disruption shows MBTA's alert below its times.
 */
const MbtaTrackerWidgetView: React.FC<MbtaTrackerWidgetViewProps> = ({
  trains,
  elapsedSeconds,
  isLoading,
  isError,
  error
}) => {
  if (isError) {
    return (
      <Stack sx={{ height: '100%', alignItems: 'center', justifyContent: 'center', gap: '1cqw', color: 'white' }}>
        <ErrorOutline sx={{ fontSize: '7cqw', color: '#ef4244' }} />
        <Typography sx={{ fontSize: '2.6cqw', opacity: 0.8 }}>{error?.message ?? "Couldn't load train times"}</Typography>
      </Stack>
    );
  }

  if (isLoading || !trains) {
    return (
      <Stack sx={{ height: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress size="8cqw" color="primary" />
      </Stack>
    );
  }

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '3cqw', height: '100%' }}>
      <LineColumn line={GREEN_LINE} status={countDownLine(trains.greenLine, elapsedSeconds)} />
      <LineColumn line={ORANGE_LINE} status={countDownLine(trains.orangeLine, elapsedSeconds)} />
    </Box>
  );
};

/**
 * MBTA train times on the bay dashboard.
 */
const MbtaTrackerWidget: React.FC<BayDashboardWidgetProps> = ({ size }) => {
  const { data: trains, dataUpdatedAt, isLoading, isError, error } = useGetMbtaNextTrains();

  // ticks every second so the minutes count down and flash between refreshes
  const now = useNow(1000);
  const dataAgeMs = now.getTime() - dataUpdatedAt;
  const elapsedSeconds = Math.max(0, Math.floor(dataAgeMs / 1000));

  const hasData = trains !== undefined;
  const isExpired = hasData && dataAgeMs > EXPIRED_AFTER_MS; // 5 minute cutoff for failed refreshes
  // no MBTA response yet; empty times mean 'unknown' not 'no trains'
  const isNeverFetched = trains?.fetchAgeMs === null;
  const isUnavailable = isExpired || isNeverFetched;
  // age of the train times; how old they were when the response arrived, plus how long the TV has held this info
  const mbtaAgeMs = dataAgeMs + (trains?.fetchAgeMs ?? 0);
  const isMbtaStale = trains?.fetchAgeMs != null && mbtaAgeMs > STALE_AFTER_MS; // backend cannot reach MBTA
  const isStale = hasData && (isError || dataAgeMs > STALE_AFTER_MS || isMbtaStale); // warning icon when data has not synced within 1 minute

  const minutesSinceUpdate = Math.max(1, Math.floor(mbtaAgeMs / 60000));

  return (
    <NERWidget size={size}>
      <Stack sx={{ height: '100%' }}>
        <TrackerTitle isStale={isStale && !isUnavailable} minutesSinceUpdate={minutesSinceUpdate} />
        <Box sx={{ flex: 1, minHeight: 0, mt: '1.3cqw' }}>
          <MbtaTrackerWidgetView
            trains={trains}
            elapsedSeconds={elapsedSeconds}
            isLoading={isLoading}
            isError={(isError && !hasData) || isUnavailable}
            error={error}
          />
        </Box>
      </Stack>
    </NERWidget>
  );
};

export default MbtaTrackerWidget;
