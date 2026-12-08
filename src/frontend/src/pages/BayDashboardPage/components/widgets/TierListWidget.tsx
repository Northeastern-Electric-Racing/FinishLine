/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Box, Stack, Typography } from '@mui/material';
import LoadingIndicator from '../../../../components/LoadingIndicator';
import NERWidget from '../../../../components/NERWidget';
import { BayDashboardWidgetProps } from '../../../../utils/bay-dashboard.utils';

// TODO(#4706): replace with BayDashboardTier and PublicBayDashboardTierListEntry from shared
enum Tier {
  S = 'S',
  A = 'A',
  B = 'B',
  D = 'D',
  F = 'F'
}

interface TierListEntry {
  teamName: string;
  head: { firstName: string; lastName: string };
  overdueCount: number;
  tier: Tier;
}

// TODO(#4706): remove once the widget loads the tier list from the endpoint
const SEED_TIER_LIST: TierListEntry[] = [
  { teamName: 'Software', head: { firstName: 'Maximillian', lastName: 'Meoli' }, overdueCount: 0, tier: Tier.S },
  { teamName: 'Marketing', head: { firstName: 'Ethan', lastName: 'Herrell' }, overdueCount: 0, tier: Tier.S },
  { teamName: 'Data Acquisition', head: { firstName: 'Andrew', lastName: 'Berkovich' }, overdueCount: 1, tier: Tier.S },
  { teamName: 'Finance', head: { firstName: 'Matthew', lastName: 'Clarke' }, overdueCount: 1, tier: Tier.S },
  { teamName: 'Electrical', head: { firstName: 'Nathan', lastName: 'Yost' }, overdueCount: 3, tier: Tier.A },
  { teamName: 'Battery', head: { firstName: 'Noah', lastName: 'Crane' }, overdueCount: 2, tier: Tier.A },
  { teamName: 'Controls', head: { firstName: 'Samuel', lastName: 'Ehlers' }, overdueCount: 3, tier: Tier.A },
  { teamName: 'Mechanical', head: { firstName: 'Waverly', lastName: 'Hassman' }, overdueCount: 5, tier: Tier.B },
  { teamName: 'Suspension', head: { firstName: 'Riyana', lastName: 'Roy' }, overdueCount: 4, tier: Tier.B },
  { teamName: 'Brakes', head: { firstName: 'Hugo', lastName: 'Fowler' }, overdueCount: 5, tier: Tier.B },
  { teamName: 'Operations', head: { firstName: 'John', lastName: 'Treadwell' }, overdueCount: 8, tier: Tier.D },
  { teamName: 'Aerodynamics', head: { firstName: 'Pablo', lastName: 'Sabater' }, overdueCount: 9, tier: Tier.D },
  { teamName: 'Sponsorship', head: { firstName: 'Madeleine', lastName: 'Behr' }, overdueCount: 6, tier: Tier.D },
  { teamName: 'Powertrain', head: { firstName: 'Caio', lastName: 'DaSilva' }, overdueCount: 12, tier: Tier.F },
  { teamName: 'Chassis', head: { firstName: 'Wyatt', lastName: 'Bracy' }, overdueCount: 15, tier: Tier.F },
  { teamName: 'Embedded Systems', head: { firstName: 'August', lastName: 'Rosen' }, overdueCount: 10, tier: Tier.F },
  { teamName: 'Driver Interface', head: { firstName: 'Layla', lastName: 'Sheikh' }, overdueCount: 11, tier: Tier.F },
  { teamName: 'Composites', head: { firstName: 'Samuel', lastName: 'Ehlers' }, overdueCount: 13, tier: Tier.F },
  { teamName: 'Manufacturing', head: { firstName: 'Ash', lastName: 'Taylor' }, overdueCount: 18, tier: Tier.F }
];

const TIER_STYLES: { tier: Tier; label: string; color: string; labelColor: string }[] = [
  { tier: Tier.S, label: '<2 owps', color: '#DF504B', labelColor: '#5A2023' },
  { tier: Tier.A, label: '<4 owps', color: '#E5A256', labelColor: '#5C4024' },
  { tier: Tier.B, label: '<6 owps', color: '#EBD660', labelColor: '#5E592B' },
  { tier: Tier.D, label: '<10 owps', color: '#7DEC6A', labelColor: '#2F592A' },
  { tier: Tier.F, label: '10+ owps', color: '#DA52C9', labelColor: '#5A2150' }
];

// how many head tiles fit in a tier; past this the last tile becomes a "+N" count
const MAX_TILES = 5;

const BAND_HEIGHT = '17cqw';
const TILE_SIZE = '12.5cqw';

const Tile: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Stack
    sx={{
      width: TILE_SIZE,
      height: TILE_SIZE,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
      p: '0.8cqw',
      bgcolor: '#000000',
      color: 'white',
      textAlign: 'center',
      overflow: 'hidden'
    }}
  >
    {children}
  </Stack>
);

// TODO(#4715): show the head's Slack photo instead of their name
const HeadTile: React.FC<{ entry: TierListEntry }> = ({ entry }) => (
  <Tile>
    <Typography noWrap sx={{ fontSize: '2cqw', fontWeight: 'bold', lineHeight: 1.2, maxWidth: '100%' }}>
      {entry.head.firstName}
    </Typography>
    <Typography noWrap sx={{ fontSize: '2cqw', fontWeight: 'bold', lineHeight: 1.2, maxWidth: '100%' }}>
      {entry.head.lastName}
    </Typography>
  </Tile>
);

const TierBand: React.FC<{ style: (typeof TIER_STYLES)[number]; entries: TierListEntry[] }> = ({ style, entries }) => {
  const overflowing = entries.length > MAX_TILES;
  const shown = overflowing ? entries.slice(0, MAX_TILES - 1) : entries;
  const hiddenCount = entries.length - shown.length;

  return (
    <Box
      sx={{
        height: BAND_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        borderRadius: '1.5cqw',
        bgcolor: style.color,
        overflow: 'hidden'
      }}
    >
      <Stack
        sx={{
          width: '13cqw',
          height: '100%',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '1.5cqw',
          bgcolor: style.labelColor,
          color: 'white'
        }}
      >
        <Typography sx={{ fontSize: '6cqw', fontWeight: 'bold', lineHeight: 1 }}>{style.tier}</Typography>
        <Typography sx={{ fontSize: '1.7cqw', fontWeight: 'bold', lineHeight: 1.2, mt: '0.5cqw' }}>{style.label}</Typography>
      </Stack>
      <Stack direction="row" sx={{ gap: '2cqw', px: '3cqw', minWidth: 0 }}>
        {shown.map((entry) => (
          <HeadTile key={entry.teamName} entry={entry} />
        ))}
        {hiddenCount > 0 && (
          <Tile>
            <Typography sx={{ fontSize: '4cqw', fontWeight: 'bold' }}>+{hiddenCount}</Typography>
          </Tile>
        )}
      </Stack>
    </Box>
  );
};

interface TierListWidgetViewProps {
  entries?: TierListEntry[];
  isLoading?: boolean;
  error?: Error; // failed refetch keeps last tier list
}

/**
 * The large tier list, ranking each team's head by how many overdue work packages their team has.
 */
export const TierListWidgetView: React.FC<TierListWidgetViewProps> = ({ entries, isLoading, error }) => {
  if (error) return <Typography sx={{ color: 'white', fontSize: '2.4cqw' }}>{error.message}</Typography>;
  if (isLoading || !entries) return <LoadingIndicator />;

  return (
    <Stack sx={{ gap: '1.5cqw' }}>
      {TIER_STYLES.map((style) => (
        <TierBand
          key={style.tier}
          style={style}
          entries={entries.filter((entry) => entry.tier === style.tier).sort((a, b) => a.overdueCount - b.overdueCount)}
        />
      ))}
    </Stack>
  );
};

/**
 * Tier list of team heads by overdue work packages on the bay dashboard.
 */
const TierListWidget: React.FC<BayDashboardWidgetProps> = ({ size }) => {
  // TODO(#4706): load with the tier list hook using the slug, passing error only when isError && data === undefined
  return (
    <NERWidget size={size}>
      <TierListWidgetView entries={SEED_TIER_LIST} />
    </NERWidget>
  );
};

export default TierListWidget;
