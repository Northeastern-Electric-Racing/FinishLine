import { Graph_Type, Measure, Organization, Prisma, Reimbursement_Status_Type } from '@prisma/client';
import { GraphData, wbsPipe, wbsNamePipe, Permission, User } from 'shared';
import prisma from '../prisma/prisma.js';
import { getGraphCollectionQueryArgs } from '../prisma-query-args/statistics.query-args.js';
import { AccessDeniedException, DeletedException, InvalidOrganizationException, NotFoundException } from './errors.utils.js';
import { userHasPermissionNew } from './users.utils.js';
import { calculateTeamMemberAttendanceCount, calculateTeamMemberAttendancePercent } from './attendance.utils.js';

interface CarSegmentedData {
  carIds: string[];
}

export interface ProjectDataParams extends CarSegmentedData {}

export interface ChangeRequestDataParams extends CarSegmentedData {}

export interface ReimbursementRequestDataParams extends CarSegmentedData {}

const getProjectSegmentedWhereInput = (
  organizationId: string,
  carIds: string[],
  startDate: Date | null = null,
  endDate: Date | null = null
): {
  where: {
    wbsElement: { organizationId: string; dateDeleted: null; dateCreated?: { gte?: Date; lte?: Date } };
    carId?: { in: string[] };
  };
} => {
  const baseWhere: {
    where: {
      wbsElement: { organizationId: string; dateDeleted: null; dateCreated?: { gte?: Date; lte?: Date } };
      carId?: { in: string[] };
    };
  } = Prisma.validator<Prisma.ProjectFindManyArgs>()({
    where: {
      wbsElement: {
        organizationId,
        dateDeleted: null
      }
    }
  });

  if (carIds.length > 0) {
    baseWhere.where.carId = { in: carIds };
  }

  if (startDate) {
    baseWhere.where.wbsElement.dateCreated = {
      gte: startDate
    };
  }

  if (endDate) {
    baseWhere.where.wbsElement.dateCreated = { ...baseWhere.where.wbsElement.dateCreated, lte: endDate };
  }

  return baseWhere;
};

const getGraphDataForProjectBudgetByProject = async (
  _measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ProjectDataParams
): Promise<GraphData> => {
  const projects = await prisma.project.findMany({
    ...getProjectSegmentedWhereInput(organizationId, params.carIds, startDate, endDate),
    include: {
      wbsElement: true
    }
  });

  const data: GraphData = {
    tipLabel: 'Dollars',
    values: projects.map((project) => {
      return {
        value: project.budget,
        label: `${wbsPipe(project.wbsElement)} - ${project.wbsElement.name}`
      };
    })
  };

  return data;
};

const getGraphDataForProjectBudgetByTeam = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ProjectDataParams
): Promise<GraphData> => {
  const teams = await prisma.team.findMany({
    where: {
      organizationId,
      dateArchived: null
    },
    include: {
      projects: {
        ...getProjectSegmentedWhereInput(organizationId, params.carIds, startDate, endDate)
      }
    }
  });

  const data: GraphData = {
    tipLabel: 'Dollars',
    values: teams.map((team) => {
      let value = team.projects.reduce((prev, curr) => {
        return prev + curr.budget;
      }, 0);

      if (measure === Measure.AVG && team.projects.length > 0) {
        value = value / team.projects.length;
      }

      return {
        value,
        label: `${team.teamName}`
      };
    })
  };

  return data;
};

export const getGraphDataForProjectBudgetByDivision = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ProjectDataParams
): Promise<GraphData> => {
  const divisions = await prisma.team_Type.findMany({
    where: {
      organizationId
    },
    include: {
      teams: {
        where: {
          dateArchived: null
        },
        include: {
          projects: {
            ...getProjectSegmentedWhereInput(organizationId, params.carIds, startDate, endDate)
          }
        }
      }
    }
  });

  const data: GraphData = {
    tipLabel: 'Dollars',
    values: divisions.map((division) => {
      let numProjects = 0;

      let value = division.teams.reduce((prev, curr) => {
        return (
          prev +
          curr.projects.reduce((prev, curr) => {
            numProjects++;
            return prev + curr.budget;
          }, 0)
        );
      }, 0);

      if (measure === Measure.AVG && numProjects > 0) {
        value = value / numProjects;
      }

      return {
        value,
        label: `${division.name}`
      };
    })
  };

  return data;
};

const changeRequestProjectDataQueryArgs = (startDate: Date | null, endDate: Date | null) => {
  const baseWhere = Prisma.validator<Prisma.ProjectDefaultArgs>()({
    include: {
      wbsElement: {
        include: {
          changeRequests: { where: { dateSubmitted: {} } }
        }
      },
      workPackages: {
        where: {
          wbsElement: {
            dateDeleted: null
          }
        },
        include: {
          wbsElement: {
            include: {
              changeRequests: {
                where: {
                  dateSubmitted: {}
                }
              }
            }
          }
        }
      }
    }
  });

  if (startDate) {
    baseWhere.include.wbsElement.include.changeRequests.where.dateSubmitted = { gte: startDate };
    baseWhere.include.workPackages.include.wbsElement.include.changeRequests.where.dateSubmitted = { gte: startDate };
  }

  if (endDate) {
    baseWhere.include.wbsElement.include.changeRequests.where.dateSubmitted = {
      ...baseWhere.include.wbsElement.include.changeRequests.where.dateSubmitted,
      lte: endDate
    };
    baseWhere.include.workPackages.include.wbsElement.include.changeRequests.where.dateSubmitted = { lte: endDate };
  }

  return baseWhere;
};

const getGraphDataForChangeRequestsByProject = async (
  _measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ChangeRequestDataParams
): Promise<GraphData> => {
  const projects = await prisma.project.findMany({
    ...getProjectSegmentedWhereInput(organizationId, params.carIds),
    ...changeRequestProjectDataQueryArgs(startDate, endDate)
  });

  const data: GraphData = {
    tipLabel: '# Change Requests',
    values: projects.map((project) => {
      const workPackageChangeRequestsValue = project.workPackages.reduce(
        (prev, curr) => prev + curr.wbsElement.changeRequests.length,
        0
      );

      return {
        value: project.wbsElement.changeRequests.length + workPackageChangeRequestsValue,
        label: wbsNamePipe({ wbsNum: project.wbsElement, name: project.wbsElement.name })
      };
    })
  };

  return data;
};

const changeRequestTeamQueryArgs = (
  organizationId: string,
  carIds: string[],
  startDate: Date | null,
  endDate: Date | null
) => {
  return {
    include: {
      projects: {
        ...getProjectSegmentedWhereInput(organizationId, carIds),
        ...changeRequestProjectDataQueryArgs(startDate, endDate)
      }
    }
  };
};

const getGraphDataForChangeRequestsByTeam = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ChangeRequestDataParams
): Promise<GraphData> => {
  const teams = await prisma.team.findMany({
    where: { organizationId, dateArchived: null },
    ...changeRequestTeamQueryArgs(organizationId, params.carIds, startDate, endDate)
  });

  const data: GraphData = {
    tipLabel: '# Change Requests',
    values: teams.map((team) => {
      let value = team.projects.reduce((prev, curr) => {
        const workPackageChangeRequests = curr.workPackages.reduce(
          (prev, curr) => prev + curr.wbsElement.changeRequests.length,
          0
        );

        return prev + curr.wbsElement.changeRequests.length + workPackageChangeRequests;
      }, 0);

      if (measure === Measure.AVG && team.projects.length > 0) {
        value = value / team.projects.length;
      }

      return {
        value,
        label: team.teamName
      };
    })
  };

  return data;
};

const getGraphDataForChangeRequestsByDivision = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ChangeRequestDataParams
): Promise<GraphData> => {
  const divisions = await prisma.team_Type.findMany({
    where: { organizationId },
    include: {
      teams: {
        where: {
          dateArchived: null
        },
        ...changeRequestTeamQueryArgs(organizationId, params.carIds, startDate, endDate)
      }
    }
  });

  const data: GraphData = {
    tipLabel: '# Change Requests',
    values: divisions.map((division) => {
      let numProjects = 0;
      let value = division.teams.reduce((prev, curr) => {
        return (
          prev +
          curr.projects.reduce((prev, curr) => {
            numProjects++;
            const workPackageChangeRequests = curr.workPackages.reduce(
              (prev, curr) => prev + curr.wbsElement.changeRequests.length,
              0
            );

            return prev + curr.wbsElement.changeRequests.length + workPackageChangeRequests;
          }, 0)
        );
      }, 0);

      if (measure === Measure.AVG && numProjects > 0) {
        value = value / numProjects;
      }

      return {
        value,
        label: division.name
      };
    })
  };

  return data;
};

const reimbursementProductProjectDataQueryArgs = (startDate: Date | null, endDate: Date | null) => {
  const baseWhere = Prisma.validator<Prisma.ProjectDefaultArgs>()({
    include: {
      wbsElement: {
        include: {
          reimbursementProductReasons: {
            include: {
              reimbursementProduct: {
                where: {
                  dateDeleted: null,
                  reimbursementRequest: {
                    dateCreated: {}
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  if (startDate) {
    baseWhere.include.wbsElement.include.reimbursementProductReasons.include.reimbursementProduct.where.reimbursementRequest.dateCreated =
      { gte: startDate };
  }

  if (endDate) {
    baseWhere.include.wbsElement.include.reimbursementProductReasons.include.reimbursementProduct.where.reimbursementRequest.dateCreated =
      {
        ...baseWhere.include.wbsElement.include.reimbursementProductReasons.include.reimbursementProduct.where
          .reimbursementRequest.dateCreated,
        lte: endDate
      };
  }

  return baseWhere;
};

const getGraphDataForReimbursementRequestsByProject = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ReimbursementRequestDataParams
) => {
  const projects = await prisma.project.findMany({
    ...getProjectSegmentedWhereInput(organizationId, params.carIds),
    ...reimbursementProductProjectDataQueryArgs(startDate, endDate)
  });

  const data: GraphData = {
    tipLabel: 'Dollars',
    values: projects.map((project) => {
      let value = project.wbsElement.reimbursementProductReasons.reduce((prev, curr) => {
        return prev + (curr.reimbursementProduct?.cost ?? 0);
      }, 0);

      if (measure === Measure.AVG && project.wbsElement.reimbursementProductReasons.length > 0) {
        value = value / project.wbsElement.reimbursementProductReasons.length;
      }

      return {
        value: value / 100,
        label: wbsNamePipe({ wbsNum: project.wbsElement, name: project.wbsElement.name })
      };
    })
  };

  return data;
};

const reimbursementProductTeamDataQueryArgs = (
  organizationId: string,
  carIds: string[],
  startDate: Date | null,
  endDate: Date | null
) => {
  return Prisma.validator<Prisma.TeamDefaultArgs>()({
    include: {
      projects: {
        ...getProjectSegmentedWhereInput(organizationId, carIds),
        ...reimbursementProductProjectDataQueryArgs(startDate, endDate)
      }
    }
  });
};

const getGraphDataForReimbursementRequestsByTeam = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ReimbursementRequestDataParams
) => {
  const teams = await prisma.team.findMany({
    where: {
      dateArchived: null,
      organizationId
    },
    ...reimbursementProductTeamDataQueryArgs(organizationId, params.carIds, startDate, endDate)
  });

  const data: GraphData = {
    tipLabel: 'Dollars',
    values: teams.map((team) => {
      let value = team.projects.reduce((prev, curr) => {
        return (
          prev +
          curr.wbsElement.reimbursementProductReasons.reduce((prev, curr) => {
            return prev + (curr.reimbursementProduct?.cost ?? 0);
          }, 0)
        );
      }, 0);

      if (measure === Measure.AVG && team.projects.length > 0) {
        value = value / team.projects.length;
      }

      return {
        value: value / 100,
        label: team.teamName
      };
    })
  };

  return data;
};

const getGraphDataForReimbursementRequestsByDivision = async (
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: ReimbursementRequestDataParams
) => {
  const divisions = await prisma.team_Type.findMany({
    where: {
      dateDeleted: null,
      organizationId
    },
    include: {
      teams: {
        where: {
          dateArchived: null
        },
        ...reimbursementProductTeamDataQueryArgs(organizationId, params.carIds, startDate, endDate)
      }
    }
  });

  const data: GraphData = {
    tipLabel: 'Dollars',
    values: divisions.map((division) => {
      let value = division.teams.reduce((prev, curr) => {
        return (
          prev +
          curr.projects.reduce((prev, curr) => {
            return (
              prev +
              curr.wbsElement.reimbursementProductReasons.reduce((prev, curr) => {
                return prev + (curr.reimbursementProduct?.cost ?? 0);
              }, 0)
            );
          }, 0)
        );
      }, 0);

      if (measure === Measure.AVG && division.teams.length > 0) {
        value = value / division.teams.length;
      }

      return {
        value: value / 100,
        label: division.name
      };
    })
  };

  return data;
};

const getGraphDataForProjectBudgetVsReimbursedAmount = async (
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: { carIds: string[] }
): Promise<GraphData[]> => {
  const baseQuery = Prisma.validator<Prisma.ProjectFindManyArgs>()({
    where: { wbsElement: { organizationId, dateDeleted: null, dateCreated: {} }, carId: {} },
    select: {
      budget: true,
      wbsElement: {
        select: {
          carNumber: true,
          projectNumber: true,
          name: true,
          workPackageNumber: true,
          reimbursementProductReasons: {
            select: {
              reimbursementProduct: {
                where: {
                  dateDeleted: null,
                  reimbursementRequest: {
                    dateDeleted: null,
                    dateCreated: {},
                    reimbursementStatuses: {
                      some: {
                        type: Reimbursement_Status_Type.REIMBURSED
                      }
                    }
                  }
                },
                select: { cost: true }
              }
            }
          }
        }
      }
    }
  });

  if (params.carIds.length > 0) {
    baseQuery.where.carId = { in: params.carIds };
  }

  if (startDate) {
    baseQuery.where!.wbsElement!.dateCreated = {
      gte: startDate
    };
    baseQuery.select.wbsElement.select.reimbursementProductReasons.select.reimbursementProduct.where.reimbursementRequest.dateCreated =
      { gte: startDate };
  }

  if (endDate) {
    baseQuery.where.wbsElement.dateCreated = { ...baseQuery.where.wbsElement.dateCreated, lte: endDate };
    baseQuery.select.wbsElement.select.reimbursementProductReasons.select.reimbursementProduct.where.reimbursementRequest.dateCreated =
      { lte: endDate };
  }

  const projects = await prisma.project.findMany(baseQuery);

  const data: GraphData[] = [
    {
      tipLabel: 'Budget',
      values: projects.map((project) => ({
        value: project.budget,
        label: wbsNamePipe({ wbsNum: project.wbsElement, name: project.wbsElement.name })
      }))
    },
    {
      tipLabel: 'Reimbursed',
      values: projects.map((project) => ({
        value: project.wbsElement.reimbursementProductReasons.reduce(
          (prev, curr) => prev + (curr.reimbursementProduct?.cost ?? 0) / 100,
          0
        ),
        label: wbsNamePipe({ wbsNum: project.wbsElement, name: project.wbsElement.name })
      }))
    }
  ];

  return data;
};

const getGraphDataForChangeRequestByStatus = async (
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: { carIds: string[] }
): Promise<GraphData> => {
  const baseQuery: {
    where: {
      dateDeleted: null;
      organizationId: string;
      dateSubmitted: { gte?: Date; lte?: Date };
      wbsElement?: {};
    };
    include: {
      changes: boolean;
    };
  } = Prisma.validator<Prisma.Change_RequestFindManyArgs>()({
    where: {
      dateDeleted: null,
      organizationId,
      dateSubmitted: {}
    },
    include: { changes: true }
  });

  if (params.carIds.length > 0) {
    baseQuery.where.wbsElement = {
      OR: [
        { car: { carId: { in: params.carIds } } },
        { project: { carId: { in: params.carIds } } },
        { workPackage: { project: { carId: { in: params.carIds } } } }
      ]
    };
  }

  if (startDate) {
    baseQuery.where.dateSubmitted = {
      gte: startDate
    };
  }

  if (endDate) {
    baseQuery.where.dateSubmitted = { ...baseQuery.where.dateSubmitted, lte: endDate };
  }

  const changeRequests = await prisma.change_Request.findMany(baseQuery);

  const acceptedChangeRequests = changeRequests.filter((cr) => cr.accepted && cr.reviewerId !== null);

  const rejectedChangeRequests = changeRequests.filter((cr) => !cr.accepted && cr.reviewerId !== null);

  const implementedChangeRequests = changeRequests.filter((cr) => cr.reviewerId === null && cr.changes.length > 0);

  const data: GraphData = {
    tipLabel: '# Change Requests',
    values: [
      {
        value: acceptedChangeRequests.length,
        label: 'Accepted Change Requests'
      },
      {
        value: rejectedChangeRequests.length,
        label: 'Rejected Change Requests'
      },
      {
        value: implementedChangeRequests.length,
        label: 'Implemented Change Requests'
      }
    ]
  };

  return data;
};

const getMeetingAttendanceDateWhereInput = (
  startDate: Date | null,
  endDate: Date | null
): { closedAt: { not: null }; openedAt?: { gte?: Date; lte?: Date } } => {
  const where: { closedAt: { not: null }; openedAt?: { gte?: Date; lte?: Date } } = {
    closedAt: { not: null }
  };

  if (startDate) {
    where.openedAt = { gte: startDate };
  }

  if (endDate) {
    where.openedAt = { ...where.openedAt, lte: endDate };
  }

  return where;
};

const getGraphDataForAttendanceByTeam = async (
  _measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: { carIds: string[]; teamIds: string[] }
): Promise<GraphData> => {
  const teams = await prisma.team.findMany({
    where: {
      organizationId,
      dateArchived: null,
      ...(params.teamIds.length > 0 ? { teamId: { in: params.teamIds } } : {})
    },
    include: {
      members: { select: { userId: true } },
      leads: { select: { userId: true } },
      meetingAttendances: {
        where: getMeetingAttendanceDateWhereInput(startDate, endDate),
        include: { attendees: { select: { userId: true } } }
      }
    }
  });

  const data: GraphData = {
    tipLabel: '# Attendance',
    // teams with no sessions in range are excluded so they aren't confused with 0 attendance
    values: teams.flatMap((team) => {
      const numSessions = team.meetingAttendances.length;

      if (numSessions === 0) return [];

      const totalAttended = team.meetingAttendances.reduce((prev, session) => {
        return prev + calculateTeamMemberAttendanceCount(team, session.attendees);
      }, 0);

      return [
        {
          value: totalAttended / numSessions,
          label: team.teamName
        }
      ];
    })
  };

  return data;
};

const getGraphDataForAttendanceByCount = async (
  _measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: { carIds: string[]; teamIds: string[] }
): Promise<GraphData> => {
  const teams = await prisma.team.findMany({
    where: {
      organizationId,
      dateArchived: null,
      ...(params.teamIds.length > 0 ? { teamId: { in: params.teamIds } } : {})
    },
    include: {
      meetingAttendances: {
        where: getMeetingAttendanceDateWhereInput(startDate, endDate)
      }
    }
  });

  const data: GraphData = {
    tipLabel: '# Sessions',
    values: teams.map((team) => {
      return {
        value: team.meetingAttendances.length,
        label: team.teamName
      };
    })
  };

  return data;
};

const getGraphDataForAttendanceByDivision = async (
  _measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  _params: { carIds: string[] }
): Promise<GraphData> => {
  const divisions = await prisma.team_Type.findMany({
    where: { organizationId, dateDeleted: null },
    include: {
      teams: {
        where: { organizationId, dateArchived: null },
        include: {
          members: { select: { userId: true } },
          leads: { select: { userId: true } },
          meetingAttendances: {
            where: getMeetingAttendanceDateWhereInput(startDate, endDate),
            include: { attendees: { select: { userId: true } } }
          }
        }
      }
    }
  });

  const data: GraphData = {
    tipLabel: '% Attendance',
    // divisions with no sessions in range are excluded so they aren't confused with 0% attendance
    values: divisions.flatMap((division) => {
      let numSessions = 0;

      const totalPercent = division.teams.reduce((prev, team) => {
        return (
          prev +
          team.meetingAttendances.reduce((prev, session) => {
            numSessions++;
            return prev + calculateTeamMemberAttendancePercent(team, session.attendees);
          }, 0)
        );
      }, 0);

      if (numSessions === 0) return [];

      return [
        {
          value: totalPercent / numSessions,
          label: division.name
        }
      ];
    })
  };

  return data;
};

export const getGraphData = (
  graphType: Graph_Type,
  measure: Measure,
  organizationId: string,
  startDate: Date | null,
  endDate: Date | null,
  params: { carIds: string[]; teamIds: string[] }
): Promise<GraphData[]> => {
  switch (graphType) {
    case Graph_Type.PROJECT_BUDGET_BY_PROJECT:
      return getGraphDataForProjectBudgetByProject(measure, organizationId, startDate, endDate, params).then((val) => [val]);
    case Graph_Type.PROJECT_BUDGET_BY_TEAM:
      return getGraphDataForProjectBudgetByTeam(measure, organizationId, startDate, endDate, params).then((val) => [val]);
    case Graph_Type.PROJECT_BUDGET_BY_DIVISION:
      return getGraphDataForProjectBudgetByDivision(measure, organizationId, startDate, endDate, params).then((val) => [
        val
      ]);
    case Graph_Type.CHANGE_REQUESTS_BY_PROJECT:
      return getGraphDataForChangeRequestsByProject(measure, organizationId, startDate, endDate, params).then((val) => [
        val
      ]);
    case Graph_Type.CHANGE_REQUESTS_BY_TEAM:
      return getGraphDataForChangeRequestsByTeam(measure, organizationId, startDate, endDate, params).then((val) => [val]);
    case Graph_Type.CHANGE_REQUESTS_BY_DIVISION:
      return getGraphDataForChangeRequestsByDivision(measure, organizationId, startDate, endDate, params).then((val) => [
        val
      ]);
    case Graph_Type.REIMBURSEMENT_TOTAL_BY_PROJECT:
      return getGraphDataForReimbursementRequestsByProject(measure, organizationId, startDate, endDate, params).then(
        (val) => [val]
      );
    case Graph_Type.REIMBURSEMENT_TOTAL_BY_TEAM:
      return getGraphDataForReimbursementRequestsByTeam(measure, organizationId, startDate, endDate, params).then((val) => [
        val
      ]);
    case Graph_Type.REIMBURSEMENT_TOTAL_BY_DIVISION:
      return getGraphDataForReimbursementRequestsByDivision(measure, organizationId, startDate, endDate, params).then(
        (val) => [val]
      );
    case Graph_Type.PROJECT_BUDGET_VS_REIMBURSED_AMOUNT:
      return getGraphDataForProjectBudgetVsReimbursedAmount(organizationId, startDate, endDate, params);
    case Graph_Type.CHANGE_REQUESTS_BY_STATUS:
      return getGraphDataForChangeRequestByStatus(organizationId, startDate, endDate, params).then((val) => [val]);
    case Graph_Type.ATTENDANCE_BY_TEAM:
      return getGraphDataForAttendanceByTeam(measure, organizationId, startDate, endDate, params).then((val) => [val]);
    case Graph_Type.ATTENDANCE_BY_DIVISION:
      return getGraphDataForAttendanceByDivision(measure, organizationId, startDate, endDate, params).then((val) => [val]);
    case Graph_Type.ATTENDANCE_BY_COUNT:
      return getGraphDataForAttendanceByCount(measure, organizationId, startDate, endDate, params).then((val) => [val]);
  }
};

export const getGraphCollectionAndVerifyPermissions = async (
  user: User,
  graphCollectionId: string,
  organization: Organization
) => {
  const requestedGraphCollection = await prisma.graph_Collection.findUnique({
    where: { id: graphCollectionId, organizationId: organization.organizationId },
    ...getGraphCollectionQueryArgs(organization.organizationId)
  });

  if (!requestedGraphCollection) throw new NotFoundException('Graph Collection', graphCollectionId);
  if (requestedGraphCollection.dateDeleted) throw new DeletedException('Graph', graphCollectionId);
  if (requestedGraphCollection.organizationId !== organization.organizationId)
    throw new InvalidOrganizationException('Graph');
  if (
    !(await userHasPermissionNew(user.userId, organization.organizationId, [
      ...requestedGraphCollection.viewPermissions,
      Permission.VIEW_GRAPH
    ]))
  ) {
    throw new AccessDeniedException('You do not have permission to view graphs');
  }

  return requestedGraphCollection;
};

export const getAxisLabels = (graphType: Graph_Type): { x: string; y: string } => {
  switch (graphType) {
    case Graph_Type.CHANGE_REQUESTS_BY_DIVISION:
      return { x: 'Division', y: '# Change Requests' };
    case Graph_Type.CHANGE_REQUESTS_BY_TEAM:
      return { x: 'Team', y: '# Change Requests' };
    case Graph_Type.CHANGE_REQUESTS_BY_PROJECT:
      return { x: 'Project', y: '# Change Requests' };
    case Graph_Type.REIMBURSEMENT_TOTAL_BY_DIVISION:
    case Graph_Type.PROJECT_BUDGET_BY_DIVISION:
      return { x: 'Division', y: 'Dollars' };
    case Graph_Type.REIMBURSEMENT_TOTAL_BY_TEAM:
    case Graph_Type.PROJECT_BUDGET_BY_TEAM:
      return { x: 'Team', y: 'Dollars' };
    case Graph_Type.REIMBURSEMENT_TOTAL_BY_PROJECT:
    case Graph_Type.PROJECT_BUDGET_VS_REIMBURSED_AMOUNT:
    case Graph_Type.PROJECT_BUDGET_BY_PROJECT:
      return { x: 'Project', y: 'Dollars' };
    case Graph_Type.CHANGE_REQUESTS_BY_STATUS:
      return { x: 'Status', y: '# Change Requests' };
    case Graph_Type.ATTENDANCE_BY_TEAM:
      return { x: 'Team', y: '# Attendance' };
    case Graph_Type.ATTENDANCE_BY_DIVISION:
      return { x: 'Division', y: '% Attendance' };
    case Graph_Type.ATTENDANCE_BY_COUNT:
      return { x: 'Team', y: '# Sessions' };
  }
};
