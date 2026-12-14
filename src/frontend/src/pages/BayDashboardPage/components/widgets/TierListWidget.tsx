/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Box, Stack, Typography } from '@mui/material';
import { BAY_DASHBOARD_TIER_THRESHOLDS, BayDashboardTier, PublicBayDashboardTierListEntry } from 'shared';
import LoadingIndicator from '../../../../components/LoadingIndicator';
import NERWidget from '../../../../components/NERWidget';
import { useGetBayDashboardTierList } from '../../../../hooks/bay-dashboard.hooks';
import { BayDashboardWidgetProps } from '../../../../utils/bay-dashboard.utils';

/**
 * Label under a tier's letter, e.g. "<6 owps" for S, or "26+ owps" for F which has no threshold.
 * Built from the shared thresholds so the labels stay in sync with the backend tier assignments.
 */
const tierLabel = (tier: BayDashboardTier): string => {
  const threshold = BAY_DASHBOARD_TIER_THRESHOLDS.find((t) => t.tier === tier);
  if (threshold) return `<${threshold.maxOverdueCount + 1} owps`;
  const highestMax = Math.max(...BAY_DASHBOARD_TIER_THRESHOLDS.map((t) => t.maxOverdueCount));
  return `${highestMax + 1}+ owps`;
};

const TIER_STYLES: { tier: BayDashboardTier; label: string; color: string; labelColor: string }[] = [
  { tier: BayDashboardTier.S, label: tierLabel(BayDashboardTier.S), color: '#DF504B', labelColor: '#5A2023' },
  { tier: BayDashboardTier.A, label: tierLabel(BayDashboardTier.A), color: '#E5A256', labelColor: '#5C4024' },
  { tier: BayDashboardTier.B, label: tierLabel(BayDashboardTier.B), color: '#EBD660', labelColor: '#5E592B' },
  { tier: BayDashboardTier.D, label: tierLabel(BayDashboardTier.D), color: '#7DEC6A', labelColor: '#2F592A' },
  { tier: BayDashboardTier.F, label: tierLabel(BayDashboardTier.F), color: '#DA52C9', labelColor: '#5A2150' }
];

// how many head tiles fit in a tier; past this the last tile is replaced by a "+N" count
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
const HeadTile: React.FC<{ entry: PublicBayDashboardTierListEntry }> = ({ entry }) => (
  <Tile>
    <Typography noWrap sx={{ fontSize: '2cqw', fontWeight: 'bold', lineHeight: 1.2, maxWidth: '100%' }}>
      {entry.head.firstName}
    </Typography>
    <Typography noWrap sx={{ fontSize: '2cqw', fontWeight: 'bold', lineHeight: 1.2, maxWidth: '100%' }}>
      {entry.head.lastName}
    </Typography>
  </Tile>
);

const TierBand: React.FC<{ style: (typeof TIER_STYLES)[number]; entries: PublicBayDashboardTierListEntry[] }> = ({ style, entries }) => {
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
        {/* plain text, not a tile, so it stays apart from the heads' photos */}
        {hiddenCount > 0 && (
          <Typography sx={{ fontSize: '4cqw', fontWeight: 'bold', color: 'white', flexShrink: 0, alignSelf: 'center' }}>
            +{hiddenCount}
          </Typography>
        )}
      </Stack>
    </Box>
  );
};

interface TierListWidgetViewProps {
  entries?: PublicBayDashboardTierListEntry[];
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
const TierListWidget: React.FC<BayDashboardWidgetProps> = ({ size, slug }) => {
  const { data: entries, isLoading, isError, error } = useGetBayDashboardTierList(slug);

  return (
    <NERWidget size={size}>
      {slug && (
        <TierListWidgetView
          entries={entries}
          isLoading={isLoading}
          error={isError && entries === undefined ? error ?? undefined : undefined}
        />
      )}
    </NERWidget>
  );
};

export default TierListWidget;
