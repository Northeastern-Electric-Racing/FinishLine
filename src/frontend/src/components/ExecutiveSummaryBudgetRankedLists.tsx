import Box from '@mui/material/Box';
import { useBudgetSummary } from '../hooks/exec-summaries.hooks';
import BudgetRankedList from './BudgetRankedList';
import ErrorPage from '../pages/ErrorPage';
import LoadingIndicator from './LoadingIndicator';

interface ExecutiveSummaryBudgetRankedListsProps {
  executiveSummaryId: string;
  teamTypeId?: string;
}

/**
 * 2x2 grid of ranked lists: most overbudget and most expensive projects and teams.
 */
const ExecutiveSummaryBudgetRankedLists: React.FC<ExecutiveSummaryBudgetRankedListsProps> = ({
  executiveSummaryId,
  teamTypeId
}) => {
  const { data: budget, isLoading, isError, error } = useBudgetSummary(executiveSummaryId, teamTypeId);

  if (isError) return <ErrorPage message={error?.message} />;
  if (isLoading || !budget) return <LoadingIndicator />;

  const groupLabel = teamTypeId ? 'Subteams' : 'Teams';

  return (
    <Box display="grid" gap={4} gridTemplateColumns={{ xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }}>
      <BudgetRankedList heading="Most Overbudget Projects" items={budget.mostOverbudgetProjects} />
      <BudgetRankedList heading="Most Expensive Projects" items={budget.mostExpensiveProjects} />
      <BudgetRankedList heading={`Most Overbudget ${groupLabel}`} items={budget.mostOverbudgetDivisions} />
      <BudgetRankedList heading={`Most Expensive ${groupLabel}`} items={budget.mostExpensiveDivisions} />
    </Box>
  );
};

export default ExecutiveSummaryBudgetRankedLists;
