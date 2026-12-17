import { Redirect, useHistory, useParams } from 'react-router-dom';
import { isAdmin, isGuest, Term } from 'shared';
import LoadingIndicator from '../../components/LoadingIndicator';
import {
  useEditNewMemberSignUps,
  useEditRecruitmentCycle,
  useGetAllExecutiveSummaries,
  useGetNewMemberCalendarEvents
} from '../../hooks/exec-summaries.hooks';
import { useAllTeamTypes } from '../../hooks/team-types.hooks';
import { useCurrentUser } from '../../hooks/users.hooks';
import { routes } from '../../utils/routes';
import ErrorPage from '../ErrorPage';
import EditRecruitmentCycleView from './EditRecruitmentCycleView';

const EditRecruitmentCyclePage: React.FC = () => {
  const { executiveSummaryId, term } = useParams<{ executiveSummaryId: string; term: string }>();
  const user = useCurrentUser();
  const history = useHistory();
  const {
    data: summaries,
    isLoading: summariesLoading,
    isError: summariesError,
    error: summariesErr
  } = useGetAllExecutiveSummaries();
  const { data: teamTypes, isLoading: teamTypesLoading, isError: teamTypesError, error: teamTypesErr } = useAllTeamTypes();
  const { data: events, isLoading: eventsLoading, isError: eventsError, error: eventsErr } = useGetNewMemberCalendarEvents();
  const { mutateAsync, isLoading: isSaving } = useEditRecruitmentCycle(executiveSummaryId);
  const { mutateAsync: editSignUps, isLoading: isSavingSignUps } = useEditNewMemberSignUps();

  if (isGuest(user.role) || !(isAdmin(user.role) || user.isOperations)) return <Redirect to={routes.EXECUTIVE_SUMMARIES} />;
  if (summariesError) return <ErrorPage message={summariesErr?.message} />;
  if (teamTypesError) return <ErrorPage message={teamTypesErr?.message} />;
  if (eventsError) return <ErrorPage message={eventsErr?.message} />;
  if (summariesLoading || teamTypesLoading || eventsLoading || !summaries || !teamTypes || !events)
    return <LoadingIndicator />;

  const executiveSummary = summaries.find((summary) => summary.executiveSummaryId === executiveSummaryId);
  if (!executiveSummary) return <ErrorPage message="Executive summary not found" />;
  if (!Object.values(Term).includes(term as Term)) return <ErrorPage message="Invalid term" />;
  // undefined when the executive summary has no cycle for this term yet; saving creates it
  const recruitmentCycle = executiveSummary.recruitmentCycles.find((cycle) => cycle.term === term);

  return (
    <EditRecruitmentCycleView
      term={term as Term}
      recruitmentCycle={recruitmentCycle}
      carName={executiveSummary.car.name}
      events={events}
      seasonStartDate={executiveSummary.seasonStartDate}
      seasonEndDate={executiveSummary.seasonEndDate}
      onSaveSignUps={(eventId, signUps) => editSignUps({ eventId, signUps })}
      isSavingSignUps={isSavingSignUps}
      teamTypes={teamTypes.filter((t) => !t.dateDeleted)}
      onMutate={mutateAsync}
      isSaving={isSaving}
      exitEditMode={() => history.push(routes.EXECUTIVE_SUMMARIES)}
    />
  );
};

export default EditRecruitmentCyclePage;
