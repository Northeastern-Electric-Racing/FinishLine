-- CreateTable
CREATE TABLE "Bay_Dashboard_Slack_Mention" (
    "bayDashboardSlackMentionId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "slackChannelId" TEXT NOT NULL,
    "slackMessageTs" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateDeleted" TIMESTAMP(3),
    "userCreatedId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,

    CONSTRAINT "Bay_Dashboard_Slack_Mention_pkey" PRIMARY KEY ("bayDashboardSlackMentionId")
);

-- CreateIndex
CREATE INDEX "Bay_Dashboard_Slack_Mention_organizationId_createdAt_idx" ON "Bay_Dashboard_Slack_Mention"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Bay_Dashboard_Slack_Mention_userCreatedId_idx" ON "Bay_Dashboard_Slack_Mention"("userCreatedId");

-- CreateIndex
CREATE UNIQUE INDEX "Bay_Dashboard_Slack_Mention_slackChannelId_slackMessageTs_key" ON "Bay_Dashboard_Slack_Mention"("slackChannelId", "slackMessageTs");

-- AddForeignKey
ALTER TABLE "Bay_Dashboard_Slack_Mention" ADD CONSTRAINT "Bay_Dashboard_Slack_Mention_userCreatedId_fkey" FOREIGN KEY ("userCreatedId") REFERENCES "User"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bay_Dashboard_Slack_Mention" ADD CONSTRAINT "Bay_Dashboard_Slack_Mention_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

