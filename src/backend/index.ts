import express, { Router } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { getUserAndOrganization, prodHeaders, requireJwtDev, requireJwtProd } from './src/utils/auth.utils.js';
import { errorHandler } from './src/utils/errors.utils.js';
import { getCurrentCar } from './src/utils/car.utils.js';
import userRouter from './src/routes/users.routes.js';
import projectRouter from './src/routes/projects.routes.js';
import teamsRouter from './src/routes/teams.routes.js';
import workPackagesRouter from './src/routes/work-packages.routes.js';
import changeRequestsRouter from './src/routes/change-requests.routes.js';
import descriptionBulletsRouter from './src/routes/description-bullets.routes.js';
import tasksRouter from './src/routes/tasks.routes.js';
import reimbursementRequestsRouter from './src/routes/reimbursement-requests.routes.js';
import notificationsRouter from './src/routes/notifications.routes.js';
import wbsElementTemplatesRouter from './src/routes/wbs-element-templates.routes.js';
import carsRouter from './src/routes/cars.routes.js';
import organizationRouter from './src/routes/organizations.routes.js';
import recruitmentRouter from './src/routes/recruitment.routes.js';
import { getReceiver } from './src/integrations/slack.js';
import './src/routes/slack.routes.js';
import announcementsRouter from './src/routes/announcements.routes.js';
import onboardingRouter from './src/routes/onboarding.routes.js';
import popUpsRouter from './src/routes/pop-up.routes.js';
import statisticsRouter from './src/routes/statistics.routes.js';
import retrospectiveRouter from './src/routes/retrospective.routes.js';
import partsRouter from './src/routes/parts.routes.js';
import financeRouter from './src/routes/finance.routes.js';
import rulesRouter from './src/routes/rules.routes.js';
import calendarRouter from './src/routes/calendar.routes.js';
import prospectiveSponsorRouter from './src/routes/prospective-sponsor.routes.js';
import attendanceRouter from './src/routes/attendance.routes.js';
import icsRouter from './src/routes/ics.routes.js';
import agentRouter from './src/routes/agent.routes.js';
import { mcpNodeHandler } from './src/mcp/handler.js';
import { attachAuthInfo, requireApiToken } from './src/utils/mcp-auth.utils.js';
import dashboardsRouter from './src/routes/dashboards.routes.js';
import dateMarkersRouter from './src/routes/date-markers.routes.js';
import execSummaryRouter from './src/routes/exec-summaries.routes.js';
import { withRequestContext } from './src/utils/request-context.utils.js';
import { logRequests } from './src/utils/request-logger.utils.js';
import bayDashboardRouter from './src/routes/bay-dashboard.routes.js';
import bayDashboardAdminRouter from './src/routes/bay-dashboard-admin.routes.js';
import mbtaRouter from './src/routes/mbta.routes.js';
import weatherRouter from './src/routes/weather.routes.js';

const app = express();

// Global request logging and context middleware
app.use(withRequestContext);
app.use(logRequests);

const port = process.env.PORT || 3001;
const isProd = process.env.NODE_ENV === 'production';

// cors options
const allowedHeaders = isProd ? prodHeaders : '*';

// Build list of allowed origins
const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://finishlinebyner.com',
  'https://qa.finishlinebyner.com'
];

const options: cors.CorsOptions = {
  origin: (origin, callback) => {
    // allow requests with no origin like postman or curl requests
    if (!origin) return callback(null, true);

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    callback(new Error('Not allowed by CORS'));
  },
  methods: 'GET, POST, DELETE',
  credentials: true,
  preflightContinue: true,
  exposedHeaders: '*',
  optionsSuccessStatus: 204,
  allowedHeaders
};

// Mount Slack Bolt receiver BEFORE other middleware to handle raw body parsing
// Bolt's receiver handles its own body parsing and request verification
// The receiver is configured to handle requests at /slack/events
// Only mount if Slack is configured (when SLACK_BOT_TOKEN is set)
const receiver = getReceiver();
if (receiver) {
  app.use(receiver.router as unknown as Router);
}

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'healthy' });
});

// so that we can use cookies and json
app.use(cookieParser());
app.use(express.json());

// cors settings
app.use(cors(options));

// Public ICS feed routes — mounted before JWT middleware so calendar apps can subscribe without auth
app.use('/ics', icsRouter);

// Bay TV can display the dashboard read-only with no one logged in
app.use('/bay-dashboard', bayDashboardRouter);
app.use('/mbta', mbtaRouter);
app.use('/weather', weatherRouter);

// API token routes — mounted before the JWT middleware so that per-user API tokens authenticate here
// and ONLY here. Keeping this above the cookie middleware is what stops a token from reaching the
// rest of the API.
app.use('/agent', agentRouter);

// The MCP endpoint, authenticated with the same per-user API tokens. JSON-RPC requires POST, so it
// cannot sit behind the readOnlyGuard the /agent router uses and is mounted separately. Its tools are
// registered per domain in src/mcp; tools that change data use registerWriteTool, and the services
// they call do the permission checks. getCurrentCar runs after requireApiToken, since it needs the
// organization, and scopes car specific tools to the carid header the same way the app does.
// The handler is async, so its rejections are forwarded to the error handler rather than dropped.
app.all('/mcp', requireApiToken, getCurrentCar, attachAuthInfo, (req, res, next) => {
  mcpNodeHandler(req, res, req.body).catch(next);
});

// ensure each request is authorized using JWT
app.use(isProd ? requireJwtProd : requireJwtDev);

// get user and organization
app.use(getUserAndOrganization);

// get current car
app.use(getCurrentCar);

// routes
app.use('/users', userRouter);
app.use('/projects', projectRouter);
app.use('/teams', teamsRouter);
app.use('/work-packages', workPackagesRouter);
app.use('/change-requests', changeRequestsRouter);
app.use('/description-bullets', descriptionBulletsRouter);
app.use('/tasks', tasksRouter);
app.use('/reimbursement-requests', reimbursementRequestsRouter);
app.use('/notifications', notificationsRouter);
app.use('/templates', wbsElementTemplatesRouter);
app.use('/cars', carsRouter);
app.use('/organizations', organizationRouter);
app.use('/recruitment', recruitmentRouter);
app.use('/pop-ups', popUpsRouter);
app.use('/announcements', announcementsRouter);
app.use('/onboarding', onboardingRouter);
app.use('/statistics', statisticsRouter);
app.use('/retrospective', retrospectiveRouter);
app.use('/parts', partsRouter);
app.use('/finance', financeRouter);
app.use('/rules', rulesRouter);
app.use('/calendar', calendarRouter);
app.use('/prospective-sponsors', prospectiveSponsorRouter);
app.use('/attendance', attendanceRouter);
app.use('/dashboards', dashboardsRouter);
app.use('/date-markers', dateMarkersRouter);
app.use('/executive-summaries', execSummaryRouter);
app.use('/bay-dashboard', bayDashboardAdminRouter);
app.use('/', (_req, res) => {
  res.status(200).json('Welcome to FinishLine');
});

// custom error handler middleware
app.use(errorHandler);

// start the server
app.listen(port, () => {
  console.log(
    `FinishLine listening at http://localhost:${port}. Currently running in ${isProd ? 'production' : 'development'} mode.`
  );
  console.log(`\n
  ███████╗██╗███╗   ██╗██╗███████╗██╗  ██╗██╗     ██╗███╗   ██╗███████╗
  ██╔════╝██║████╗  ██║██║██╔════╝██║  ██║██║     ██║████╗  ██║██╔════╝
  █████╗  ██║██╔██╗ ██║██║███████╗███████║██║     ██║██╔██╗ ██║█████╗
  ██╔══╝  ██║██║╚██╗██║██║╚════██║██╔══██║██║     ██║██║╚██╗██║██╔══╝
  ██║     ██║██║ ╚████║██║███████║██║  ██║███████╗██║██║ ╚████║███████╗
  ╚═╝     ╚═╝╚═╝  ╚═══╝╚═╝╚══════╝╚═╝  ╚═╝╚══════╝╚═╝╚═╝  ╚═══╝╚══════╝`);
});
