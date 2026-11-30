import { useMutation, useQuery, useQueryClient } from 'react-query';
import {
  BudgetSummary,
  CompetitionPerformance,
  EditCompetitionPerformanceArgs,
  CompetitionDocumentsSummary,
  EditCompetitionDocumentsSummaryArgs,
  EditRecruitmentCycleArgs,
  RecruitmentCycle,
  ExecutiveSummary,
  NewMemberSignUpEvent,
  VehicleDevelopmentSummary
} from 'shared';
import {
  editCompetitionPerformance,
  editCompetitionDocumentsSummary,
  editExecutiveSummary,
  editRecruitmentCycle,
  getAllExecutiveSummaries,
  getBudgetSummary,
  getNewMemberSignUpEvents,
  getSingleExecutiveSummary,
  getVehicleDevelopmentSummary
} from '../apis/exec-summaries.api';
import { useToast } from './toasts.hooks';

export interface EditExecSummaryPayload {
  seasonStartDate?: Date | null;
  seasonEndDate?: Date | null;
  goals: string;
  winsAndImprovements: string;
  budgetNotes: string;
  recruitmentNotes: string;
}

/**
 * Custom react hook to get all the executive summaries
 *
 * @returns all the executive summaries
 */
export const useGetAllExecutiveSummaries = () => {
  return useQuery<ExecutiveSummary[], Error>(['executive-summaries'], async () => {
    const { data } = await getAllExecutiveSummaries();
    return data;
  });
};

/**
 * Custom react hook to get a single executive summary
 *
 * @param id Id of the executive summary to get
 * @returns the executive summary
 */
export const useSingleExecutiveSummary = (id: string) => {
  return useQuery<ExecutiveSummary, Error>(['executive-summaries', id], async () => {
    const { data } = await getSingleExecutiveSummary(id);
    return data;
  });
};

/**
 * Custom react hook to get the vehicle development summary of an executive summary
 *
 * @param id Id of the executive summary
 * @param teamId optional id of a team to filter the projects by
 * @returns the vehicle development summary
 */
export const useVehicleDevelopmentSummary = (id: string, teamId?: string) => {
  return useQuery<VehicleDevelopmentSummary, Error>(['executive-summaries', id, 'vehicle-development', teamId], async () => {
    const { data } = await getVehicleDevelopmentSummary(id, teamId);
    return data;
  });
};

/**
 * Custom react hook to get the budget summary of an executive summary
 *
 * @param id Id of the executive summary
 * @param teamTypeId optional id of a team type to filter the budget down to
 * @returns the budget summary
 */
export const useBudgetSummary = (id: string, teamTypeId?: string) => {
  return useQuery<BudgetSummary, Error>(['executive-summaries', id, 'budget', teamTypeId], async () => {
    const { data } = await getBudgetSummary(id, teamTypeId);
    return data;
  });
};

/**
 * Custom React Hook to edit an executive summary.
 *
 * @param executiveSummaryId The id of the executive summary being edited
 * @returns the edited executive summary
 */
export const useEditExecutiveSummary = (executiveSummaryId: string) => {
  const queryClient = useQueryClient();
  return useMutation<ExecutiveSummary, Error, EditExecSummaryPayload>(
    ['executive-summaries', 'edit'],
    async (formData: EditExecSummaryPayload) => {
      const { data } = await editExecutiveSummary(executiveSummaryId, formData);
      queryClient.setQueryData(['executive-summaries', executiveSummaryId], data);
      queryClient.invalidateQueries(['executive-summaries']);
      return data;
    }
  );
};

/**
 * Custom react hook to get all new member events with their sign up counts
 *
 * @returns the new member sign up events
 */
export const useGetNewMemberSignUpEvents = () => {
  return useQuery<NewMemberSignUpEvent[], Error>(['executive-summaries', 'new-member-sign-ups'], async () => {
    const { data } = await getNewMemberSignUpEvents();
    return data;
  });
};

/**
 * Custom React Hook to edit a competition performance.
 *
 * NOTE: a field that is undefined (omitted from the payload) is left unchanged on the server,
 * and a field that is null is cleared.
 *
 * @param competitionPerformanceId The id of the competition performance being edited
 * @returns the updated competition performance
 */
export const useEditCompetitionPerformance = (competitionPerformanceId: string) => {
  const queryClient = useQueryClient();
  return useMutation<CompetitionPerformance, Error, EditCompetitionPerformanceArgs>(
    ['executive-summaries', 'competition-performance', 'edit'],
    async (formData: EditCompetitionPerformanceArgs) => {
      const { data } = await editCompetitionPerformance(competitionPerformanceId, formData);
      queryClient.invalidateQueries(['executive-summaries']);
      return data;
    }
  );
};

/**
 * Custom React Hook to edit the competition documents summary of an executive summary.
 *
 * @param executiveSummaryId The id of the executive summary whose documents summary is being edited
 * @returns the edited competition documents summary
 */
export const useEditCompetitionDocumentsSummary = (executiveSummaryId: string) => {
  const queryClient = useQueryClient();
  return useMutation<CompetitionDocumentsSummary, Error, EditCompetitionDocumentsSummaryArgs>(
    ['executive-summaries', 'competition-documents-summary', 'edit'],
    async (payload: EditCompetitionDocumentsSummaryArgs) => {
      const { data } = await editCompetitionDocumentsSummary(executiveSummaryId, payload);
      queryClient.invalidateQueries(['executive-summaries']);
      return data;
    }
  );
};

/**
 * Custom React Hook to edit the recruitment cycle for a term of an executive summary.
 * The recruitment cycle is created if the executive summary has none for that term yet.
 *
 * NOTE: a stat that is undefined (omitted from the payload) is left unchanged on the server,
 * and a stat that is null is cleared. Division counts replace the existing ones entirely.
 *
 * @param executiveSummaryId The id of the executive summary the recruitment cycle belongs to
 * @returns the updated recruitment cycle
 */
export const useEditRecruitmentCycle = (executiveSummaryId: string) => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<RecruitmentCycle, Error, EditRecruitmentCycleArgs>(
    ['executive-summaries', 'recruitment-cycle', 'edit'],
    async (payload: EditRecruitmentCycleArgs) => {
      const { data } = await editRecruitmentCycle(executiveSummaryId, payload);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['executive-summaries']);
        toast.success('Recruitment cycle updated successfully!');
      },
      onError: (error) => {
        toast.error(error.message, 5000);
      }
    }
  );
};
