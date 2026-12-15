import { Graph_Type, Organization, User, Graph_Display_Type, Special_Permission } from '@prisma/client';
import {
  batmanAppAdmin,
  supermanAdmin,
  theVisitorGuest,
  wonderwomanGuest,
  member,
  robinMember,
  cyborgMember,
  greenlanternHead,
  aquamanLeadership,
  flashAdmin
} from '../test-data/users.test-data.js';
import {
  createTestCar,
  createTestOrganization,
  createTestProject,
  createTestTeam,
  createTestTeamType,
  createTestUser,
  resetUsers
} from '../test-utils.js';
import StatisticsService from '../../src/services/statistics.services.js';
import { AccessDeniedException, HttpException, NotFoundException } from '../../src/utils/errors.utils.js';
import { Graph, Measure, SpecialPermission } from 'shared';
import prisma from '../../src/prisma/prisma.js';

describe('Statistics Tests', () => {
  let orgId: string;
  let organization: Organization;
  let user: User;
  let graph: Graph;
  let expectedCreatedGraphBase: any;

  beforeEach(async () => {
    organization = await createTestOrganization();
    user = await createTestUser(supermanAdmin, organization.organizationId);
    orgId = organization.organizationId;
    expectedCreatedGraphBase = {
      title: 'New Graph',
      measure: 'SUM',
      userCreatedId: user.userId,
      userDeletedId: null,
      organizationId: orgId
    };
    graph = await StatisticsService.createGraph(
      user,
      'New Graph',
      Graph_Type.PROJECT_BUDGET_BY_TEAM,
      Measure.SUM,
      Graph_Display_Type.BAR,
      organization,
      [],
      [],
      new Date(),
      new Date(new Date().getTime() + 10000)
    );
  });

  afterEach(async () => {
    await resetUsers();
  });

  describe('Create Graph', () => {
    it('Create graph fails if user does not have permission', async () => {
      await expect(
        async () =>
          await StatisticsService.createGraph(
            await createTestUser(wonderwomanGuest, orgId),
            'New Graph',
            Graph_Type.CHANGE_REQUESTS_BY_TEAM,
            Measure.SUM,
            Graph_Display_Type.BAR,
            organization,
            [],
            [],
            new Date(),
            new Date(new Date().getTime() + 10000)
          )
      ).rejects.toThrow(new AccessDeniedException('You do not have permission to create a graph'));
    });

    it('Throws if end date is before start date', async () => {
      await expect(
        async () =>
          await StatisticsService.createGraph(
            user,
            'New Graph',
            Graph_Type.CHANGE_REQUESTS_BY_DIVISION,
            Measure.SUM,
            Graph_Display_Type.PIE,
            organization,
            [],
            [],
            new Date('12/12/2024'),
            new Date(new Date('12/12/2024').getTime() - 10000)
          )
      ).rejects.toThrow(new HttpException(400, 'End date must be after start date'));
    });

    it('Create graph works for getting total project budget by division', async () => {
      const division = await createTestTeamType(undefined, orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const car = await createTestCar(orgId, user.userId);
      await createTestProject(user, orgId, team.teamId, car.carId);
      await createTestProject(user, orgId, team.teamId, car.carId, 0, 2);

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.PROJECT_BUDGET_BY_DIVISION,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('12/12/1970'),
        new Date(new Date('12/12/2024').getTime() + 10000)
      );

      expect(result).toMatchObject({
        ...expectedCreatedGraphBase,
        graphType: 'PROJECT_BUDGET_BY_DIVISION',
        graphDisplayType: 'BAR'
      });

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: 'Dollars',
          values: [
            {
              label: 'aTeam',
              value: 2000
            }
          ]
        }
      ]);
    });

    it('Create graph works for getting average project budget by division and using Pie Chart', async () => {
      const division = await createTestTeamType(undefined, orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const car = await createTestCar(orgId, user.userId);
      await createTestProject(user, orgId, team.teamId, car.carId);
      await createTestProject(user, orgId, team.teamId, car.carId, 0, 2);

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.PROJECT_BUDGET_BY_DIVISION,
        Measure.AVG,
        Graph_Display_Type.PIE,
        organization,
        [],
        [],
        new Date('12/12/1970'),
        new Date(new Date('12/12/2024').getTime() + 10000)
      );

      expect(result).toMatchObject({
        ...expectedCreatedGraphBase,
        graphType: 'PROJECT_BUDGET_BY_DIVISION',
        graphDisplayType: 'PIE',
        measure: Measure.AVG
      });
      expect(result.startDate).toStrictEqual(new Date('12/12/1970'));
      expect(result.endDate?.getTime()).toBeGreaterThan(new Date('12/12/2024').getTime());

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: 'Dollars',
          values: [
            {
              label: 'aTeam',
              value: 1000
            }
          ]
        }
      ]);
    });

    it('Create graph works for getting average project budget by division neglecting deleted projects', async () => {
      const division = await createTestTeamType(undefined, orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const car = await createTestCar(orgId, user.userId);
      await createTestProject(user, orgId, team.teamId, car.carId);
      await createTestProject(user, orgId, team.teamId, car.carId, 0, 2, new Date());

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.PROJECT_BUDGET_BY_DIVISION,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('12/12/1970'),
        new Date(new Date().getTime() + 100000)
      );

      expect(result).toMatchObject({
        ...expectedCreatedGraphBase,
        graphType: 'PROJECT_BUDGET_BY_DIVISION',
        graphDisplayType: 'BAR',
        measure: Measure.SUM
      });
      expect(result.startDate).toStrictEqual(new Date('12/12/1970'));
      expect(result.endDate?.getTime()).toBeGreaterThan(new Date('12/12/2024').getTime());

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: 'Dollars',
          values: [
            {
              label: 'aTeam',
              value: 1000
            }
          ]
        }
      ]);
    });

    it('Create graph works for undefined start and end times', async () => {
      const division = await createTestTeamType(undefined, orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const car = await createTestCar(orgId, user.userId);
      await createTestProject(user, orgId, team.teamId, car.carId);
      await createTestProject(user, orgId, team.teamId, car.carId, 0, 2, new Date());

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.PROJECT_BUDGET_BY_DIVISION,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [],
        []
      );

      expect(result).toMatchObject({
        ...expectedCreatedGraphBase,
        graphType: 'PROJECT_BUDGET_BY_DIVISION',
        graphDisplayType: 'BAR',
        measure: Measure.SUM
      });
      expect(result.startDate).toStrictEqual(undefined);
      expect(result.endDate).toStrictEqual(undefined);

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: 'Dollars',
          values: [
            {
              label: 'aTeam',
              value: 1000
            }
          ]
        }
      ]);
    });

    it('Create graph works for filtering out times outside of date range', async () => {
      const division = await createTestTeamType(undefined, orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const car = await createTestCar(orgId, user.userId);
      await createTestProject(user, orgId, team.teamId, car.carId);
      await createTestProject(user, orgId, team.teamId, car.carId, 0, 2, new Date());

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.PROJECT_BUDGET_BY_DIVISION,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('12/12/1970'),
        new Date('12/12/1971')
      );

      expect(result).toMatchObject({
        ...expectedCreatedGraphBase,
        graphType: 'PROJECT_BUDGET_BY_DIVISION',
        graphDisplayType: 'BAR',
        measure: Measure.SUM
      });
      expect(result.startDate).toStrictEqual(new Date('12/12/1970'));
      expect(result.endDate).toStrictEqual(new Date('12/12/1971'));

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: 'Dollars',
          values: [
            {
              label: 'aTeam',
              value: 0
            }
          ]
        }
      ]);
    });
  });

  describe('Get Single Graph', () => {
    it('Get single graph works for valid id', async () => {
      const graph = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.REIMBURSEMENT_TOTAL_BY_TEAM,
        Measure.AVG,
        Graph_Display_Type.PIE,
        organization,
        [],
        [],
        new Date('12/12/2024'),
        new Date(new Date('12/12/2024').getTime() + 10000)
      );

      const result = await StatisticsService.getSingleGraph(graph.graphId, user, organization);
      expect(result.graphId).toBe(graph.graphId);
    });

    it('View graph fails if user does not have permission', async () => {
      const guest_user = await createTestUser(wonderwomanGuest, orgId);
      const graph = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.CHANGE_REQUESTS_BY_PROJECT,
        Measure.AVG,
        Graph_Display_Type.PIE,
        organization,
        [],
        [],
        new Date('12/12/2024'),
        new Date(new Date('12/12/2024').getTime() + 10000)
      );

      await expect(async () => StatisticsService.getSingleGraph(graph.graphId, guest_user, organization)).rejects.toThrow(
        new AccessDeniedException('You do not have permission to view graphs')
      );
    });

    it('Get single graph fails with invalid id', async () => {
      const invalidGraphId = 'invalidId';
      await expect(async () => StatisticsService.getSingleGraph(invalidGraphId, user, organization)).rejects.toThrow(
        new NotFoundException('Graph', invalidGraphId)
      );
    });
  });

  describe('Get all graph collections', () => {
    it('Succeeds and gets all the graphs the user has permission to see without permissions', async () => {
      const graph1 = await prisma.graph.create({
        data: {
          title: 'graph1',
          graphType: Graph_Type.CHANGE_REQUESTS_BY_DIVISION,
          displayGraphType: Graph_Display_Type.BAR,
          measure: Measure.AVG,
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const graph2 = await prisma.graph.create({
        data: {
          title: 'graph2',
          graphType: Graph_Type.PROJECT_BUDGET_BY_PROJECT,
          displayGraphType: Graph_Display_Type.PIE,
          measure: Measure.SUM,
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const graphCollection1 = await prisma.graph_Collection.create({
        data: {
          title: 'Graph Collection 1',
          viewPermissions: [],
          graphs: {
            connect: [{ id: graph1.id }, { id: graph2.id }]
          },
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      await prisma.graph_Collection.create({
        data: {
          title: 'Graph Collection 2',
          viewPermissions: [SpecialPermission.FINANCE_ONLY],
          graphs: {
            connect: [{ id: graph1.id }, { id: graph2.id }]
          },
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const result = await StatisticsService.getAllGraphCollections(user, organization);
      expect(result[0].userCreated.userId).toBe(user.userId);
      expect(result.length).toBe(1);
      expect(
        result.map((graphCol) => {
          return graphCol.id;
        })
      ).toEqual([graphCollection1.id]);
    });

    it('Succeeds and gets all the graphs the user has permission to see with permissions', async () => {
      user = await createTestUser({ ...batmanAppAdmin, permissions: [Special_Permission.FINANCE_ONLY] }, orgId);
      const graph1 = await prisma.graph.create({
        data: {
          title: 'graph1',
          graphType: Graph_Type.CHANGE_REQUESTS_BY_DIVISION,
          displayGraphType: Graph_Display_Type.BAR,
          measure: Measure.AVG,
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const graph2 = await prisma.graph.create({
        data: {
          title: 'graph2',
          graphType: Graph_Type.PROJECT_BUDGET_BY_PROJECT,
          displayGraphType: Graph_Display_Type.PIE,
          measure: Measure.SUM,
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const graphCollection1 = await prisma.graph_Collection.create({
        data: {
          title: 'Graph Collection 1',
          viewPermissions: [],
          graphs: {
            connect: [{ id: graph1.id }, { id: graph2.id }]
          },
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const graphCollection2 = await prisma.graph_Collection.create({
        data: {
          title: 'Graph Collection 2',
          viewPermissions: [SpecialPermission.FINANCE_ONLY],
          graphs: {
            connect: [{ id: graph1.id }, { id: graph2.id }]
          },
          userCreatedId: user.userId,
          organizationId: orgId
        }
      });

      const result = await StatisticsService.getAllGraphCollections(user, organization);
      expect(result[0].userCreated.userId).toBe(user.userId);
      expect(result.length).toBe(2);
      expect(
        result.map((graphCol) => {
          return graphCol.id;
        })
      ).toEqual([graphCollection1.id, graphCollection2.id]);
    });
  });

  describe('Edit Graph', () => {
    it('Edit graph correctly updates startDate, endDate, title, and graphType', async () => {
      const updatedStartDate = new Date('12/13/2024');
      const updatedEndDate = new Date(updatedStartDate.getTime() + 10000);
      const updatedTitle = 'Updated Graph';
      const updatedGraphType = Graph_Type.PROJECT_BUDGET_BY_PROJECT;
      const updatedMeasure = Measure.AVG;
      const updatedGraphDisplayType = Graph_Display_Type.PIE;
      const car = await createTestCar(organization.organizationId, user.userId);

      const updatedGraph = await StatisticsService.editGraph(
        user,
        graph.graphId,
        updatedTitle,
        updatedGraphType,
        updatedMeasure,
        updatedGraphDisplayType,
        organization,
        [car.carId],
        ['FINANCE_ONLY'],
        updatedStartDate,
        updatedEndDate
      );

      expect(updatedGraph.startDate).toStrictEqual(updatedStartDate);
      expect(updatedGraph.endDate).toStrictEqual(updatedEndDate);
      expect(updatedGraph.title).toStrictEqual(updatedTitle);
      expect(updatedGraph.graphType).toStrictEqual(updatedGraphType);
      expect(updatedGraph.carIds).toStrictEqual([car.carId]);
      expect(updatedGraph.graphDisplayType).toStrictEqual(updatedGraphDisplayType);
      expect(updatedGraph.specialPermissions).toStrictEqual(['FINANCE_ONLY']);
      expect(updatedGraph.measure).toStrictEqual(updatedGraph.measure);
    });

    it('Edit graph fails if the graph id is invalid', async () => {
      const invalidGraphId = 'foobar';
      await expect(
        async () =>
          await StatisticsService.editGraph(
            user,
            invalidGraphId,
            'New Graph',
            Graph_Type.PROJECT_BUDGET_BY_DIVISION,
            Measure.SUM,
            Graph_Display_Type.BAR,
            organization,
            [],
            []
          )
      ).rejects.toThrow(new NotFoundException('Graph', invalidGraphId));
    });

    it('Edit graph fails if editing user does not have edit graph permissions', async () => {
      const userEditing = await createTestUser(theVisitorGuest, orgId);
      await expect(
        async () =>
          await StatisticsService.editGraph(
            userEditing,
            graph.graphId,
            'New Graph',
            Graph_Type.PROJECT_BUDGET_BY_DIVISION,
            Measure.SUM,
            Graph_Display_Type.BAR,
            organization,
            [],
            []
          )
      ).rejects.toThrow(new AccessDeniedException('You do not have permission to edit a graph'));
    });

    it('Edit graph fails if graph is deleted', async () => {
      // Todo - Implement deleting graphs before testing for this
    });

    it('Throws if end date is before start date', async () => {
      await expect(
        async () =>
          await StatisticsService.editGraph(
            user,
            graph.graphId,
            'New Graph',
            Graph_Type.PROJECT_BUDGET_BY_DIVISION,
            Measure.SUM,
            Graph_Display_Type.BAR,
            organization,
            [],
            [],
            new Date(),
            new Date(new Date().getTime() - 10000)
          )
      ).rejects.toThrow(new HttpException(400, 'End date must be after start date'));
    });
  });

  describe('Attendance Graphs', () => {
    it('Create graph averages attendance count by team per session for both sum and average measures, excluding open sessions', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const m1 = await createTestUser(member, orgId);
      const m2 = await createTestUser(robinMember, orgId);
      const m3 = await createTestUser(cyborgMember, orgId);
      await prisma.team.update({
        where: { teamId: team.teamId },
        data: { members: { connect: [m1, m2, m3].map((m) => ({ userId: m.userId })) } }
      });

      // 2 attended: head + m1 out of head + m1 + m2 + m3
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-01'),
          closedAt: new Date('2024-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '1',
          attendees: { connect: [user, m1].map((u) => ({ userId: u.userId })) }
        }
      });

      // 4 attended
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-08'),
          closedAt: new Date('2024-01-08T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '2',
          attendees: { connect: [user, m1, m2, m3].map((u) => ({ userId: u.userId })) }
        }
      });

      // still open (no closedAt) - must be excluded regardless of attendees
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-15'),
          closedAt: null,
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '3',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      // closed, but outside the queried date range - must be excluded
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2020-01-01'),
          closedAt: new Date('2020-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '4',
          attendees: { connect: [user, m1, m2, m3].map((u) => ({ userId: u.userId })) }
        }
      });

      const sumResult = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_TEAM,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      // attendance counts are always averaged per session, so SUM matches AVG
      expect(sumResult.graphData).toStrictEqual([
        {
          tipLabel: '# Attendance',
          values: [
            {
              label: team.teamName,
              value: 3
            }
          ]
        }
      ]);

      const avgResult = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_TEAM,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      expect(avgResult.graphData).toStrictEqual([
        {
          tipLabel: '# Attendance',
          values: [
            {
              label: team.teamName,
              value: 3
            }
          ]
        }
      ]);
    });

    it('Create graph works for getting average attendance percent by division, aggregating across teams', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const teamA = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const teamAMember1 = await createTestUser(member, orgId);
      const teamAMember2 = await createTestUser(robinMember, orgId);
      const teamAMember3 = await createTestUser(cyborgMember, orgId);
      await prisma.team.update({
        where: { teamId: teamA.teamId },
        data: {
          members: { connect: [teamAMember1, teamAMember2, teamAMember3].map((m) => ({ userId: m.userId })) }
        }
      });

      const teamBHead = await createTestUser(greenlanternHead, orgId);
      const teamB = await createTestTeam(teamBHead.userId, division.teamTypeId, orgId);
      const teamBMember1 = await createTestUser(aquamanLeadership, orgId);
      const teamBMember2 = await createTestUser(wonderwomanGuest, orgId);
      const teamBMember3 = await createTestUser(flashAdmin, orgId);
      await prisma.team.update({
        where: { teamId: teamB.teamId },
        data: {
          members: { connect: [teamBMember1, teamBMember2, teamBMember3].map((m) => ({ userId: m.userId })) }
        }
      });

      // team A: 50% attendance
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamA.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-01'),
          closedAt: new Date('2024-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '1',
          attendees: { connect: [user, teamAMember1].map((u) => ({ userId: u.userId })) }
        }
      });

      // team B: 100% attendance
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamB.teamId,
          userCreatedId: teamBHead.userId,
          openedAt: new Date('2024-01-08'),
          closedAt: new Date('2024-01-08T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '2',
          attendees: {
            connect: [teamBHead, teamBMember1, teamBMember2, teamBMember3].map((u) => ({ userId: u.userId }))
          }
        }
      });

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_DIVISION,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: '% Attendance',
          values: [
            {
              label: division.name,
              value: 75
            }
          ]
        }
      ]);
    });

    it('Create graph excludes teams with no closed sessions in range from attendance by team', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const teamA = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const teamAMember = await createTestUser(member, orgId);
      await prisma.team.update({
        where: { teamId: teamA.teamId },
        data: { members: { connect: [{ userId: teamAMember.userId }] } }
      });

      const teamBHead = await createTestUser(greenlanternHead, orgId);
      const teamB = await createTestTeam(teamBHead.userId, division.teamTypeId, orgId);

      // team A: 1 attended
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamA.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-01'),
          closedAt: new Date('2024-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '1',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      // team B: closed session outside the range
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamB.teamId,
          userCreatedId: teamBHead.userId,
          openedAt: new Date('2020-01-01'),
          closedAt: new Date('2020-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '2',
          attendees: { connect: [{ userId: teamBHead.userId }] }
        }
      });

      // team B: open session inside the range
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamB.teamId,
          userCreatedId: teamBHead.userId,
          openedAt: new Date('2024-01-08'),
          closedAt: null,
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '3',
          attendees: { connect: [{ userId: teamBHead.userId }] }
        }
      });

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_TEAM,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: '# Attendance',
          values: [
            {
              label: teamA.teamName,
              value: 1
            }
          ]
        }
      ]);
    });

    it('Create graph excludes divisions with no closed sessions in range from attendance by division', async () => {
      const divisionWithSessions = await createTestTeamType('aDivision', orgId);
      const divisionWithoutSessions = await createTestTeamType('bDivision', orgId);
      const teamA = await createTestTeam(user.userId, divisionWithSessions.teamTypeId, orgId);
      const teamBHead = await createTestUser(greenlanternHead, orgId);
      await createTestTeam(teamBHead.userId, divisionWithoutSessions.teamTypeId, orgId);

      // team A: 100% attendance
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamA.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-01'),
          closedAt: new Date('2024-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '1',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_DIVISION,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: '% Attendance',
          values: [
            {
              label: divisionWithSessions.name,
              value: 100
            }
          ]
        }
      ]);
    });

    it('Create graph forces average measure and no cars for attendance graphs', async () => {
      const car = await createTestCar(orgId, user.userId);

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_TEAM,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [car.carId],
        []
      );

      expect(result.measure).toStrictEqual(Measure.AVG);
      expect(result.carIds).toStrictEqual([]);
    });

    it('Edit graph forces average measure and no cars for attendance graphs', async () => {
      const car = await createTestCar(orgId, user.userId);

      const result = await StatisticsService.editGraph(
        user,
        graph.graphId,
        'Updated Graph',
        Graph_Type.ATTENDANCE_BY_DIVISION,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [car.carId],
        []
      );

      expect(result.measure).toStrictEqual(Measure.AVG);
      expect(result.carIds).toStrictEqual([]);
    });

    it('Create graph counts closed sessions in range for attendance by count, excluding open sessions', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);

      // 2 closed sessions in range
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-01'),
          closedAt: new Date('2024-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '1',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-08'),
          closedAt: new Date('2024-01-08T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '2',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      // still open (no closedAt) - must be excluded
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-15'),
          closedAt: null,
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '3',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      // closed, but outside the queried date range - must be excluded
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: team.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2020-01-01'),
          closedAt: new Date('2020-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '4',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_COUNT,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: '# Sessions',
          values: [
            {
              label: team.teamName,
              value: 2
            }
          ]
        }
      ]);
    });

    it('Create graph includes teams with no sessions as 0 for attendance by count', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_COUNT,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01')
      );

      expect(result.graphData).toStrictEqual([
        {
          tipLabel: '# Sessions',
          values: [
            {
              label: team.teamName,
              value: 0
            }
          ]
        }
      ]);
    });

    it('Create graph only shows the selected teams for attendance graphs', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const teamA = await createTestTeam(user.userId, division.teamTypeId, orgId);
      const teamBHead = await createTestUser(greenlanternHead, orgId);
      const teamB = await createTestTeam(teamBHead.userId, division.teamTypeId, orgId);

      // team A: 1 session
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamA.teamId,
          userCreatedId: user.userId,
          openedAt: new Date('2024-01-01'),
          closedAt: new Date('2024-01-01T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '1',
          attendees: { connect: [{ userId: user.userId }] }
        }
      });

      // team B: 1 session, not selected - must be excluded
      await prisma.meeting_Attendance.create({
        data: {
          organizationId: orgId,
          teamId: teamB.teamId,
          userCreatedId: teamBHead.userId,
          openedAt: new Date('2024-01-08'),
          closedAt: new Date('2024-01-08T01:00:00'),
          slackChannelId: 'aChannel',
          slackMessageTimestamp: '2',
          attendees: { connect: [{ userId: teamBHead.userId }] }
        }
      });

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_COUNT,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        new Date('2023-12-01'),
        new Date('2024-02-01'),
        undefined,
        [teamA.teamId]
      );

      expect(result.teamIds).toStrictEqual([teamA.teamId]);
      expect(result.graphData).toStrictEqual([
        {
          tipLabel: '# Sessions',
          values: [
            {
              label: teamA.teamName,
              value: 1
            }
          ]
        }
      ]);
    });

    it('Create graph forces no teams for non-attendance graphs', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.PROJECT_BUDGET_BY_TEAM,
        Measure.SUM,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        undefined,
        undefined,
        undefined,
        [team.teamId]
      );

      expect(result.teamIds).toStrictEqual([]);
    });

    it('Create graph forces no teams for attendance by division graphs', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);

      const result = await StatisticsService.createGraph(
        user,
        'New Graph',
        Graph_Type.ATTENDANCE_BY_DIVISION,
        Measure.AVG,
        Graph_Display_Type.BAR,
        organization,
        [],
        [],
        undefined,
        undefined,
        undefined,
        [team.teamId]
      );

      expect(result.teamIds).toStrictEqual([]);
    });

    it('Create graph fails if a selected team is archived', async () => {
      const division = await createTestTeamType('aDivision', orgId);
      const team = await createTestTeam(user.userId, division.teamTypeId, orgId);
      await prisma.team.update({ where: { teamId: team.teamId }, data: { dateArchived: new Date() } });

      await expect(
        async () =>
          await StatisticsService.createGraph(
            user,
            'New Graph',
            Graph_Type.ATTENDANCE_BY_TEAM,
            Measure.AVG,
            Graph_Display_Type.BAR,
            organization,
            [],
            [],
            undefined,
            undefined,
            undefined,
            [team.teamId]
          )
      ).rejects.toThrow(new HttpException(400, 'Cannot add an archived team to a graph'));
    });

    it('Create graph fails if a selected team does not exist', async () => {
      const invalidTeamId = 'invalidId';
      await expect(
        async () =>
          await StatisticsService.createGraph(
            user,
            'New Graph',
            Graph_Type.ATTENDANCE_BY_TEAM,
            Measure.AVG,
            Graph_Display_Type.BAR,
            organization,
            [],
            [],
            undefined,
            undefined,
            undefined,
            [invalidTeamId]
          )
      ).rejects.toThrow(new NotFoundException('Team', invalidTeamId));
    });
  });
});
