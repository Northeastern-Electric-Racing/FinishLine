import { useQuery } from 'react-query';
import { RetrospectiveProject } from 'shared';
import { getRetrospectiveTimelines } from '../apis/retrospective.api';

export const useGetRetrospectiveTimelines = (startDate?: Date, endDate?: Date, enabled: boolean = true) =>
  useQuery<RetrospectiveProject[], Error>(
    ['retrospective-timelines', startDate, endDate],
    async () => {
      const { data } = await getRetrospectiveTimelines(startDate, endDate);
      return data;
    },
    // keep showing the last window's results while a new start date loads, so the chart stays mounted and its expanded
    // rows aren't reset by a loading spinner
    { enabled, keepPreviousData: true }
  );
