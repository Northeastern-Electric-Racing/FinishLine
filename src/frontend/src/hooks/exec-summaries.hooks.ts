import { useMutation, useQuery, useQueryClient } from 'react-query';
import {
  BudgetSummary,
  TeamAttendanceSeries,
  CompetitionPerformance,
  EditCompetitionPerformanceArgs,
  CompetitionDocumentsSummary,
  EditCompetitionDocumentsSummaryArgs,
  EditNewMemberSignUpsArgs,
  EditRecruitmentCycleArgs,
  MembershipSummary,
  NewMemberCalendarEvent,
  RecruitmentCycle,
  ExecutiveSummary,
  NewMemberSignUpEvent,
  VehicleDevelopmentSummary
} from 'shared';
import {
  editCompetitionPerformance,
  editCompetitionDocumentsSummary,
  editExecutiveSummary,
  editNewMemberSignUps,
  editRecruitmentCycle,
  getNewMemberCalendarEvents,
  getAllExecutiveSummaries,
  getBudgetSummary,
  getTeamAttendance,
  getMembershipSummary,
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
 * Custom react hook to get weekly meeting attendance for each subteam of a team type
 *
 * @param id Id of the executive summary
 * @param teamTypeId Id of the team type; the query is disabled until one is selected
 * @returns the attendance series for each subteam
 */
export const useTeamAttendance = (id: string, teamTypeId?: string) => {
  return useQuery<TeamAttendanceSeries[], Error>(
    ['executive-summaries', id, 'team-attendance', teamTypeId],
    async () => {
      const { data } = await getTeamAttendance(id, teamTypeId!);
      return data;
    },
    { enabled: !!teamTypeId }
  );
};

/**
 * Custom react hook to get the membership summary (key metrics) of an executive summary
 *
 * @param id Id of the executive summary
 * @param teamTypeId optional id of a team type to scope the metrics to
 * @returns the membership summary
 */
export const useMembershipSummary = (id: string, teamTypeId?: string) => {
  return useQuery<MembershipSummary, Error>(['executive-summaries', id, 'membership', teamTypeId], async () => {
    const { data } = await getMembershipSummary(id, teamTypeId);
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
  return useMutation<RecruitmentCycle, Error, EditRecruitmentCycleArgs>(
    ['executive-summaries', 'recruitment-cycle', 'edit'],
    async (payload: EditRecruitmentCycleArgs) => {
      const { data } = await editRecruitmentCycle(executiveSummaryId, payload);
      return data;
    },
    {
      // success/error toasts are shown by the calling view
      onSuccess: () => {
        queryClient.invalidateQueries(['executive-summaries']);
      }
    }
  );
};

/**
 * Custom react hook to get every event on the new member calendar, including past events
 * and events whose sign ups have not been recorded yet
 *
 * @returns the new member calendar events
 */
export const useGetNewMemberCalendarEvents = () => {
  return useQuery<NewMemberCalendarEvent[], Error>(['executive-summaries', 'new-member-events'], async () => {
    const { data } = await getNewMemberCalendarEvents();
    return data;
  });
};

/**
 * Custom React Hook to set the number of new member sign ups recorded for an event.
 *
 * @returns a mutation taking the event id and its sign ups (null clears it)
 */
export const useEditNewMemberSignUps = () => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<NewMemberCalendarEvent, Error, { eventId: string } & EditNewMemberSignUpsArgs>(
    async ({ eventId, signUps }) => {
      const { data } = await editNewMemberSignUps(eventId, { signUps });
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['executive-summaries']);
        toast.success('Sign-ups updated successfully!');
      },
      onError: (error) => {
        toast.error(error.message, 5000);
      }
    }
  );
};
