/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { renderHook, waitFor } from '@testing-library/react';
import { AxiosResponse } from 'axios';
import { RetrospectiveProject } from 'shared';
import AppContextQuery from '../../app/AppContextQuery';
import { mockPromiseAxiosResponse } from '../test-support/test-data/test-utils.stub';
import { getRetrospectiveTimelines } from '../../apis/retrospective.api';
import { useGetRetrospectiveTimelines } from '../../hooks/retrospective.hooks';

const wrapper = ({ children }: { children: React.ReactNode }) => <AppContextQuery>{children}</AppContextQuery>;

vi.mock('../../apis/retrospective.api');

// the hook only passes the response through, so any project shape will do
const januaryProjects = [{ id: 'january' }] as unknown as RetrospectiveProject[];

describe('retrospective hooks', () => {
  it("keeps the last window's projects while a new start date loads", async () => {
    const mockedGetTimelines = getRetrospectiveTimelines as jest.Mock<Promise<AxiosResponse<RetrospectiveProject[]>>>;
    mockedGetTimelines.mockReturnValue(mockPromiseAxiosResponse<RetrospectiveProject[]>(januaryProjects));

    const { result, rerender } = renderHook(({ startDate }) => useGetRetrospectiveTimelines(startDate), {
      wrapper,
      initialProps: { startDate: new Date(2026, 0, 1) }
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // the next window's request never finishes, so the hook stays on its loading state
    mockedGetTimelines.mockReturnValue(new Promise(() => {}));
    rerender({ startDate: new Date(2026, 1, 1) });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.isFetching).toBe(true);
    expect(result.current.data).toEqual(januaryProjects);
  });
});
