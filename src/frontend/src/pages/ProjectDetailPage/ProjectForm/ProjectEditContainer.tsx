/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */
import {
  ProjectDetail,
  ProjectProposedChanges,
  ProjectProposedChangesCreateArgs,
  StandardChangeRequest,
  wbsPipe,
  projectEditNeedsReview
} from 'shared';
import { useAllLinkTypes, useEditSingleProject } from '../../../hooks/projects.hooks';
import { bulletsToObject } from '../../../utils/form';
import { useToast } from '../../../hooks/toasts.hooks';
import { useState } from 'react';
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

type LinkTypes = NonNullable<ReturnType<typeof useAllLinkTypes>['data']>;

interface ProjectEditContainerProps {
  project: ProjectDetail;
  exitEditMode: () => void;
  // the declined change request being edited and resubmitted, if the form was opened from one
  resubmitCrId?: string;
}

interface ProjectEditFormProps extends ProjectEditContainerProps {
  allLinkTypes: LinkTypes;
  // what the declined change request proposed, when resubmitting
  proposedChanges?: ProjectProposedChanges;
}

/**
 * The project edit form, once everything it starts from has loaded. It mounts once, so its starting values (like the
 * lead and manager a declined change request proposed) are set once and a refetch doesn't reset them
 */
const ProjectEditForm: React.FC<ProjectEditFormProps> = ({
  project,
  exitEditMode,
  resubmitCrId,
  allLinkTypes,
  proposedChanges
}) => {
  const toast = useToast();
  const history = useHistory();
  const queryClient = useQueryClient();
  // when resubmitting, the lead and manager start as exactly what the declined change request proposed, so a lead or
  // manager it cleared stays cleared
  const [managerId, setManagerId] = useState<string | undefined>(
    proposedChanges ? proposedChanges.manager?.userId.toString() : project.manager?.userId.toString()
  );
  const [leadId, setLeadId] = useState<string | undefined>(
    proposedChanges ? proposedChanges.lead?.userId.toString() : project.lead?.userId.toString()
  );

  const { mutateAsync: mutateCRAsync, isLoading: isCRHookLoading } = useCreateStandardChangeRequest();
  const { mutateAsync: editProject, isLoading: isEditProjectLoading } = useEditSingleProject(project.wbsNum);
  // the form stays mounted while resubmitting, so a failed resubmit keeps the edits and the why text for a retry
  const { mutateAsync: resubmitChangeRequest } = useResubmitChangeRequest(resubmitCrId ?? '');

  if (isCRHookLoading || isEditProjectLoading) return <LoadingIndicator />;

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

  /**
   * Saves the edit, as a direct edit, a new change request or a resubmit
   * @returns whether it saved, so the why step only closes once it has
   */
  const onSubmit = async (data: ProjectFormInput, why?: string, requestedReviewerId?: string): Promise<boolean> => {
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
        return true;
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
        return true;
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
      return true;
    } catch (e) {
      if (e instanceof Error) toast.error(e.message);
      return false;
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

/**
 * Loads what the project edit form starts from (the link types, and the declined change request when resubmitting),
 * then shows the form
 */
const ProjectEditContainer: React.FC<ProjectEditContainerProps> = ({ project, exitEditMode, resubmitCrId }) => {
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

  if (allLinkTypesIsError) return <ErrorPage message={allLinkTypesError.message} />;
  if (resubmitCrId && resubmitCRIsError) return <ErrorPage message={resubmitCRError.message} />;
  if (!allLinkTypes || allLinkTypesIsLoading) return <LoadingIndicator />;
  if (resubmitCrId && (resubmitCRIsLoading || !resubmitCR)) return <LoadingIndicator />;

  return (
    <ProjectEditForm
      project={project}
      exitEditMode={exitEditMode}
      resubmitCrId={resubmitCrId}
      allLinkTypes={allLinkTypes}
      proposedChanges={(resubmitCR as StandardChangeRequest | undefined)?.projectProposedChanges}
    />
  );
};

export default ProjectEditContainer;
