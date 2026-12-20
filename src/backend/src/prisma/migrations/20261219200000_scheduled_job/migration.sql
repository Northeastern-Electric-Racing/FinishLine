-- CreateTable
CREATE TABLE "Scheduled_Job" (
    "name" TEXT NOT NULL,
    "lastScheduledFor" TIMESTAMP(3),
    "runningSince" TIMESTAMP(3),
    "lastStartedAt" TIMESTAMP(3),
    "lastFinishedAt" TIMESTAMP(3),
    "lastSucceeded" BOOLEAN,
    "lastError" TEXT,

    CONSTRAINT "Scheduled_Job_pkey" PRIMARY KEY ("name")
);

