import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import { BudgetSummary } from 'shared';
import { formatDollars } from '../utils/exec-summary.utils';

interface BudgetSpendingChangeProps {
  budgetSummary: BudgetSummary;
  showDollars?: boolean;
}

/**
 * How total spending changed compared to the previous car, with a trend icon.
 */
const BudgetSpendingChange: React.FC<BudgetSpendingChangeProps> = ({ budgetSummary, showDollars = true }) => {
  const { totalSpent, previousTotalSpent, previousCarName } = budgetSummary;
  if (previousTotalSpent === undefined) return <Typography variant="body2">No previous car to compare to</Typography>;

  const change = totalSpent - previousTotalSpent;
  const Icon = change >= 0 ? TrendingUpIcon : TrendingDownIcon;
  const dollars = `${change >= 0 ? '+' : '-'}${formatDollars(Math.abs(change))}`;
  const percentValue = previousTotalSpent ? (Math.abs(change) / previousTotalSpent) * 100 : undefined;
  const percent = percentValue === undefined ? 'no prior spending' : `${percentValue.toFixed(showDollars ? 1 : 0)}%`;
  const signedPercent = percentValue === undefined ? percent : `${change >= 0 ? '+' : '-'}${percent}`;
  const text = showDollars ? `${dollars} (${percent})` : signedPercent;

  return (
    <Box
      display="flex"
      alignItems="center"
      gap={1}
      {...(showDollars && { border: '1px solid white', borderRadius: 1, px: 2, py: 0.75 })}
    >
      <Icon fontSize="small" />
      <Typography variant="body2">
        {text} from {previousCarName ?? 'previous car'}
      </Typography>
    </Box>
  );
};

export default BudgetSpendingChange;
