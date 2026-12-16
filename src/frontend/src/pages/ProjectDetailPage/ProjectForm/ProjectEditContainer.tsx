/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */
import {
  ProjectDetail,
  ProjectProposedChangesCreateArgs,
  StandardChangeRequest,
  wbsPipe,
  projectEditNeedsReview
} from 'shared';
import { useAllLinkTypes, useEditSingleProject } from '../../../hooks/projects.hooks';
import { bulletsToObject } from '../../../utils/form';
import { useToast } from '../../../hooks/toasts.hooks';
import { useEffect, useState } from 'react';
import { ProjectFormInput } from './ProjectForm';
import LoadingIndicator from '../../../components/LoadingIndicator';
import ErrorPage from '../../ErrorPage';
import { getRequiredLinkTypeNames } from '../../../utils/link.utils';
import * as yup from 'yup';
import {
  CreateStandardChangeRequestPayload,
  useCreateStandardChangeRequest,
  useResubmitChangeRequest,
  useSingleChangeRequest
} from '../../../hooks/change-requests.hooks';
import { routes } from '../../../utils/routes';
import { useHistory } from 'react-router-dom';
import ProjectFormContainer from './ProjectForm';
import { useQueryClient } from 'react-query';

interface ProjectEditContainerProps {
  project: ProjectDetail;
  exitEditMode: () => void;
  // the declined change request being edited and resubmitted, if the form was opened from one
  resubmitCrId?: string;
}

const ProjectEditContainer: React.FC<ProjectEditContainerProps> = ({ project, exitEditMode, resubmitCrId }) => {
  const toast = useToast();
  const history = useHistory();
  const queryClient = useQueryClient();
  const [managerId, setManagerId] = useState<string | undefined>(project.manager?.userId.toString());
  const [leadId, setLeadId] = useState<string | undefined>(project.lead?.userId.toString());

  const { mutateAsync: mutateCRAsync, isLoading: isCRHookLoading } = useCreateStandardChangeRequest();
  const { mutateAsync: editProject, isLoading: isEditProjectLoading } = useEditSingleProject(project.wbsNum);
  const { mutateAsync: resubmitChangeRequest, isLoading: isResubmitLoading } = useResubmitChangeRequest(resubmitCrId ?? '');

  const {
    data: allLinkTypes,
    isLoading: allLinkTypesIsLoading,
    isError: allLinkTypesIsError,
    error: allLinkTypesError
  } = useAllLinkTypes();

  // the declined change request whose proposed changes pre-fill the form when resubmitting
  const {
    data: resubmitCR,
    isLoading: resubmitCRIsLoading,
    isError: resubmitCRIsError,
    error: resubmitCRError
  } = useSingleChangeRequest(resubmitCrId ?? '', !!resubmitCrId);
  const proposedChanges = (resubmitCR as StandardChangeRequest | undefined)?.projectProposedChanges;

  // the lead and manager also start from what the declined change request proposed
  useEffect(() => {
    if (!proposedChanges) return;
    setLeadId(proposedChanges.lead?.userId.toString());
    setManagerId(proposedChanges.manager?.userId.toString());
  }, [proposedChanges]);

  if (allLinkTypesIsError) return <ErrorPage message={allLinkTypesError.message} />;
  if (resubmitCrId && resubmitCRIsError) return <ErrorPage message={resubmitCRError.message} />;
  if (!allLinkTypes || allLinkTypesIsLoading) return <LoadingIndicator />;
  if (resubmitCrId && (resubmitCRIsLoading || !resubmitCR)) return <LoadingIndicator />;
  if (isCRHookLoading || isEditProjectLoading || isResubmitLoading) return <LoadingIndicator />;

  // when resubmitting, start from what the declined change request proposed instead of the project as it is
  const name = proposedChanges?.name ?? project.name;
  const budget = proposedChanges?.budget ?? project.budget;
  const summary = proposedChanges?.summary ?? project.summary;
  const descriptionBullets = bulletsToObject(proposedChanges?.descriptionBullets ?? project.descriptionBullets);
  const links = (proposedChanges?.links ?? project.links).map((link) => ({
    linkId: link.linkId,
    url: link.url,
    linkTypeName: link.linkType.name
  }));

  const requiredLinkTypeNames = getRequiredLinkTypeNames(allLinkTypes);
  const projectLinkTypeNames = links.map((link) => link.linkTypeName);
  requiredLinkTypeNames
    .filter((name) => !projectLinkTypeNames.includes(name))
    .forEach((name) => links.push({ linkId: '-1', url: '', linkTypeName: name }));

  const defaultValues: ProjectFormInput = {
    name,
    budget,
    summary,
    teamIds: [],
    carNumber: project.wbsNum.carNumber,
    links,
    descriptionBullets,
    workPackages: project.workPackages.map((wp) => ({
      workPackageId: wp.id,
      name: wp.name,
      startDate: wp.startDate,
      duration: wp.duration,
      blockedBy: wp.blockedBy.map((blocker) => wbsPipe(blocker.wbsNum)),
      descriptionBullets: bulletsToObject(wp.descriptionBullets),
      stage: wp.stage ?? 'NONE'
    }))
  };

  const schema = yup.object().shape({
    name: yup.string().required('Name is required!'),
    budget: yup.number().required('Budget is required!').min(0).integer('Budget must be an even dollar amount!'),
    summary: yup.string().required('Summary is required!'),
    leadId: yup.string().optional(),
    managerId: yup.string().optional(),
    links: yup.array().of(
      yup.object().shape({
        linkTypeName: yup.string().required('Link Type is required!'),
        url: yup.string().required('URL is required!').url('Invalid URL')
      })
    )
  });

  const onSubmit = async (data: ProjectFormInput, why?: string, requestedReviewerId?: string) => {
    const { name, budget, summary, links, descriptionBullets } = data;

    const projectPayload: ProjectProposedChangesCreateArgs = {
      name,
      summary,
      // when resubmitting, keep the teams the declined change request proposed
      teamIds: (proposedChanges?.teams ?? project.teams).map((team) => team.teamId),
      budget,
      descriptionBullets,
      links,
      leadId,
      managerId,
      workPackageProposedChanges: []
    };

    try {
      // editing a declined change request always resubmits it, whatever changed
      if (resubmitCrId) {
        if (!why) throw new Error('Why is required to resubmit a change request');
        await resubmitChangeRequest({ why, projectProposedChanges: projectPayload });
        toast.success('Change request resubmitted successfully');
        await queryClient.refetchQueries(['projects']);
        history.push(routes.CHANGE_REQUESTS_OVERVIEW);
        return;
      }

      // budget and description bullets need a change request
      const meaningfulFieldsChanged = projectEditNeedsReview(
        project.budget,
        budget,
        bulletsToObject(project.descriptionBullets),
        descriptionBullets
      );

      if (meaningfulFieldsChanged) {
        if (!why) throw new Error('Why is required for standard change request');
        const changeRequestPayload: CreateStandardChangeRequestPayload = {
          wbsNum: project.wbsNum,
          why,
          requestedReviewerId,
          projectProposedChanges: projectPayload
        };
        await mutateCRAsync(changeRequestPayload);
        toast.success('Change request submitted successfully');
        await queryClient.refetchQueries(['projects']);
        history.push(routes.CHANGE_REQUESTS_OVERVIEW);
        return;
      }

      // everything else (name, summary, links, lead and manager) applies directly
      await editProject({
        projectId: project.id,
        name,
        budget,
        summary,
        descriptionBullets,
        links,
        leadId,
        managerId
      });
      toast.success('Project updated successfully');
      await queryClient.refetchQueries(['projects']);
      exitEditMode();
    } catch (e) {
      if (e instanceof Error) toast.error(e.message);
    }
  };

  return (
    <ProjectFormContainer
      requiredLinkTypeNames={requiredLinkTypeNames}
      exitEditMode={exitEditMode}
      project={project}
      onSubmit={onSubmit}
      setManagerId={setManagerId}
      setLeadId={setLeadId}
      defaultValues={defaultValues}
      schema={schema}
      leadId={leadId}
      managerId={managerId}
      isResubmit={!!resubmitCrId}
    />
  );
};

export default ProjectEditContainer;
