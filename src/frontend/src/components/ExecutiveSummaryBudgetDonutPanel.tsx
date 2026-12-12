import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import { useBudgetSummary } from '../hooks/exec-summaries.hooks';
import { BUDGET_CHART_COLORS, formatDollars } from '../utils/exec-summary.utils';
import BudgetDonut from './BudgetDonut';
import BudgetSpendingChange from './BudgetSpendingChange';
import ErrorPage from '../pages/ErrorPage';
import LoadingIndicator from './LoadingIndicator';

interface ExecutiveSummaryBudgetDonutPanelProps {
  executiveSummaryId: string;
  teamTypeId?: string;
}

/**
 * Donut of spending with the over/under budget badge, change from the previous season and a legend.
 */
const ExecutiveSummaryBudgetDonutPanel: React.FC<ExecutiveSummaryBudgetDonutPanelProps> = ({
  executiveSummaryId,
  teamTypeId
}) => {
  const accent = useTheme().palette.primary.main;
  const { data: budget, isLoading, isError, error } = useBudgetSummary(executiveSummaryId, teamTypeId);

  if (isError) return <ErrorPage message={error?.message} />;
  if (isLoading || !budget) return <LoadingIndicator />;

  const overage = budget.totalSpent - budget.totalBudget;
  const badgeText =
    overage > 0
      ? `${formatDollars(overage)} overbudget`
      : overage < 0
        ? `${formatDollars(-overage)} under budget`
        : 'Exactly on budget';

  // stable color per label so the legend always matches the donut
  const colorsByLabel = new Map<string, string>();
  budget.spentByDivision.values.forEach(({ label }, idx) =>
    colorsByLabel.set(label, BUDGET_CHART_COLORS[idx % BUDGET_CHART_COLORS.length])
  );

  return (
    <Box display="flex" flexWrap="wrap" alignItems="flex-start" gap={4}>
      <Box flex="1 1 220px" maxWidth={320} minWidth={0}>
        <BudgetDonut
          values={budget.spentByDivision.values}
          centerText={formatDollars(budget.totalSpent)}
          colorsByLabel={colorsByLabel}
          amountLabel="spent"
          maxSize={320}
        />
      </Box>
      <Box flex="1 1 200px" minWidth={0} pt={2}>
        <Box
          sx={{
            border: '1px solid white',
            borderRadius: 1,
            px: 2,
            py: 1,
            mb: 2,
            textAlign: 'center',
            color: overage > 0 ? accent : 'success.main'
          }}
        >
          <Typography variant="h6" sx={{ textTransform: 'uppercase', fontFamily: 'inherit', fontWeight: 400 }}>
            {badgeText}
          </Typography>
        </Box>
        <Box display="flex" justifyContent="center" mb={4}>
          <BudgetSpendingChange budgetSummary={budget} showDollars={false} />
        </Box>
        <Box display="flex" flexDirection="column" gap={1} pl={4}>
          {[...colorsByLabel].map(([label, color]) => (
            <Box key={label} display="flex" alignItems="center" gap={1.5}>
              <Box sx={{ width: 16, height: 16, borderRadius: '50%', backgroundColor: color, flexShrink: 0 }} />
              <Typography variant="h6" sx={{ fontWeight: 400 }}>
                {label}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
};

export default ExecutiveSummaryBudgetDonutPanel;
