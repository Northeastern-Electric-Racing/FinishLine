-- AlterTable
ALTER TABLE "Competition_Performance" ALTER COLUMN "accelerationTopTimeSeconds" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "autocrossTopTimeSeconds" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "enduranceAvgLapTimeSeconds" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "newMemberSignUps" INTEGER;

-- AlterTable
ALTER TABLE "Recruitment_Cycle" ADD COLUMN     "activeNewMembers" INTEGER,
ADD COLUMN     "retainedMembers" INTEGER;

-- AlterTable
ALTER TABLE "Recruitment_Division_Count" ADD COLUMN     "retainedMembers" INTEGER;

-- Data migration: flag the existing "Operations" team as the operations team
UPDATE "Team" t
SET "operationsTeam" = true
FROM "Organization" o
WHERE t."organizationId" = o."organizationId"
AND o."slug" = 'ner'
AND t."teamName" = 'Operations'
AND t."dateArchived" IS NULL;