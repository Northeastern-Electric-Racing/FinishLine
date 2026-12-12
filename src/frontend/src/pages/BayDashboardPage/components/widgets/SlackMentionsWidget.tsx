/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { CircularProgress, Stack, Typography } from '@mui/material';
import { BAY_DASHBOARD_SLACK_MENTION_KEYWORD, PublicBayDashboardSlackMention } from 'shared';
import NERWidget from '../../../../components/NERWidget';
import { useGetBayDashboardSlackMention } from '../../../../hooks/bay-dashboard.hooks';
import { BayDashboardWidgetProps } from '../../../../utils/bay-dashboard.utils';
import { NER_RED } from './OverdueWorkPackageCard';

const CenteredText: React.FC<{ heading: string; message?: string }> = ({ heading, message }) => (
  <Stack sx={{ height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', color: 'white' }}>
    <Typography sx={{ fontSize: '3.4cqw', fontWeight: 700, lineHeight: 1.2 }}>{heading}</Typography>
    {message && <Typography sx={{ fontSize: '2.3cqw', opacity: 0.8, lineHeight: 1.2 }}>{message}</Typography>}
  </Stack>
);

interface SlackMentionsWidgetViewProps {
  mention?: PublicBayDashboardSlackMention | null;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
}

/**
 * The newest message someone posted from Slack, with their name underneath.
 */
export const SlackMentionsWidgetView: React.FC<SlackMentionsWidgetViewProps> = ({ mention, isLoading, isError, error }) => {
  // a failed background refetch keeps showing the last message rather than blanking the TV
  if (isError && mention === undefined) {
    return <CenteredText heading="Couldn't load the latest Slack message" message={error?.message ?? 'Trying again soon'} />;
  }

  if (isLoading || mention === undefined) {
    return (
      <Stack sx={{ height: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress size="6cqw" sx={{ color: NER_RED }} />
      </Stack>
    );
  }

  if (!mention) {
    return (
      <CenteredText
        heading="Nothing posted yet"
        message={`Tag @FinishLine with ${BAY_DASHBOARD_SLACK_MENTION_KEYWORD} in Slack to post here`}
      />
    );
  }

  return (
    <Stack
      sx={{ height: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.8cqw', color: 'white', minWidth: 0 }}
    >
      <Typography
        sx={{
          fontSize: '3.3cqw',
          fontWeight: 700,
          lineHeight: 1.15,
          textAlign: 'center',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          // the small widget fits two lines, longer messages end in an ellipsis instead of spilling out
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden'
        }}
      >
        {mention.message}
      </Typography>
      <Typography noWrap sx={{ fontSize: '2.3cqw', lineHeight: 1.15, opacity: 0.8, maxWidth: '100%' }}>
        — {mention.sender.firstName} {mention.sender.lastName}
      </Typography>
    </Stack>
  );
};

/**
 * Shows the newest message someone posted to the bay dashboard by tagging the FinishLine bot with /bay-dashboard in Slack.
 * A new message replaces the old one as soon as it's posted.
 */
const SlackMentionsWidget: React.FC<BayDashboardWidgetProps> = ({ size, slug }) => {
  const { data: mention, isLoading, isError, error } = useGetBayDashboardSlackMention(slug);

  return (
    <NERWidget size={size}>
      {slug && <SlackMentionsWidgetView mention={mention} isLoading={isLoading} isError={isError} error={error} />}
    </NERWidget>
  );
};

export default SlackMentionsWidget;
