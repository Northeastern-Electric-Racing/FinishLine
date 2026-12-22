-- CreateTable
CREATE TABLE "Change_Request_Review" (
    "changeRequestReviewId" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "reviewNotes" TEXT,
    "dateReviewed" TIMESTAMP(3) NOT NULL,
    "wbsProposedChangesId" TEXT,

    CONSTRAINT "Change_Request_Review_pkey" PRIMARY KEY ("changeRequestReviewId")
);

-- CreateIndex
CREATE INDEX "Change_Request_Review_changeRequestId_idx" ON "Change_Request_Review"("changeRequestId");

-- CreateIndex
CREATE INDEX "Change_Request_Review_wbsProposedChangesId_idx" ON "Change_Request_Review"("wbsProposedChangesId");

-- CreateIndex
CREATE INDEX "Change_Request_Review_reviewerId_idx" ON "Change_Request_Review"("reviewerId");

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "Change_Request"("crId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_wbsProposedChangesId_fkey" FOREIGN KEY ("wbsProposedChangesId") REFERENCES "Wbs_Proposed_Changes"("wbsProposedChangesId") ON DELETE SET NULL ON UPDATE CASCADE;

-- add the pointer to the review that decides each change request's status
ALTER TABLE "Change_Request" ADD COLUMN "currentReviewId" TEXT;

-- backfill: one review row for every reviewed change request, from the old columns, and point the change request at it.
-- deleteWorkPackage used to deny a work package's change requests by setting accepted to false and dateReviewed to the
-- work package's dateDeleted, with no reviewer or notes, so those are recorded as denied by whoever deleted it.
-- otherwise a missing reviewer falls back to the submitter and a missing date to the submission date
WITH reviewed AS (
  SELECT
    cr.*,
    (w."dateDeleted" IS NOT NULL AND cr."dateReviewed" = w."dateDeleted") AS "deniedByDelete",
    w."deletedByUserId" AS "wbsDeletedByUserId"
  FROM "Change_Request" cr
  LEFT JOIN "WBS_Element" w ON w."wbsElementId" = cr."wbsElementId"
  WHERE cr."accepted" IS NOT NULL
),
inserted AS (
  INSERT INTO "Change_Request_Review" (
    "changeRequestReviewId",
    "changeRequestId",
    "reviewerId",
    "accepted",
    "reviewNotes",
    "dateReviewed",
    "wbsProposedChangesId"
  )
  SELECT
    gen_random_uuid()::text,
    r."crId",
    CASE
      WHEN r."deniedByDelete" THEN COALESCE(r."wbsDeletedByUserId", r."reviewerId", r."submitterId")
      ELSE COALESCE(r."reviewerId", r."submitterId")
    END,
    r."accepted",
    CASE WHEN r."deniedByDelete" THEN 'Denied: the work package was deleted' ELSE r."reviewNotes" END,
    COALESCE(r."dateReviewed", r."dateSubmitted"),
    r."wbsProposedChangesId"
  FROM reviewed r
  RETURNING "changeRequestReviewId", "changeRequestId"
)
UPDATE "Change_Request" cr
SET "currentReviewId" = inserted."changeRequestReviewId"
FROM inserted
WHERE inserted."changeRequestId" = cr."crId";

-- activation and stage gate change requests were applied when submitted but never marked reviewed, so each one that was
-- applied gets the auto-approved review new ones get: from its submitter, on the day it was submitted
WITH inserted AS (
  INSERT INTO "Change_Request_Review" (
    "changeRequestReviewId",
    "changeRequestId",
    "reviewerId",
    "accepted",
    "reviewNotes",
    "dateReviewed"
  )
  SELECT
    gen_random_uuid()::text,
    cr."crId",
    cr."submitterId",
    true,
    CASE
      WHEN cr."type" = 'ACTIVATION' THEN 'Auto-approved: activation change requests apply when submitted'
      ELSE 'Auto-approved: stage gate change requests apply when submitted'
    END,
    cr."dateSubmitted"
  FROM "Change_Request" cr
  WHERE cr."accepted" IS NULL
    AND cr."type" IN ('ACTIVATION', 'STAGE_GATE')
    AND EXISTS (SELECT 1 FROM "Change" c WHERE c."changeRequestId" = cr."crId")
  RETURNING "changeRequestReviewId", "changeRequestId"
)
UPDATE "Change_Request" cr
SET "currentReviewId" = inserted."changeRequestReviewId"
FROM inserted
WHERE inserted."changeRequestId" = cr."crId";

-- now that the reviews are copied over, drop the old review columns
ALTER TABLE "Change_Request" DROP CONSTRAINT "Change_Request_reviewerId_fkey";

DROP INDEX "Change_Request_reviewerId_idx";

ALTER TABLE "Change_Request"
  DROP COLUMN "accepted",
  DROP COLUMN "dateReviewed",
  DROP COLUMN "reviewNotes",
  DROP COLUMN "reviewerId";

-- CreateIndex
CREATE UNIQUE INDEX "Change_Request_currentReviewId_key" ON "Change_Request"("currentReviewId");

-- AddForeignKey
ALTER TABLE "Change_Request" ADD CONSTRAINT "Change_Request_currentReviewId_fkey" FOREIGN KEY ("currentReviewId") REFERENCES "Change_Request_Review"("changeRequestReviewId") ON DELETE SET NULL ON UPDATE CASCADE;