-- add the pointer to the review that decides each change request's status
ALTER TABLE "Change_Request" ADD COLUMN "currentReviewId" TEXT;

-- backfill: one review row for every reviewed change request, from the old columns, and point the change request at it.
-- a missing reviewer falls back to the submitter and a missing date to the submission date, since the review table
-- requires both
WITH inserted AS (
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
    cr."crId",
    COALESCE(cr."reviewerId", cr."submitterId"),
    cr."accepted",
    cr."reviewNotes",
    COALESCE(cr."dateReviewed", cr."dateSubmitted"),
    cr."wbsProposedChangesId"
  FROM "Change_Request" cr
  WHERE cr."accepted" IS NOT NULL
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

-- CreateIndex
CREATE INDEX "Change_Request_Review_reviewerId_idx" ON "Change_Request_Review"("reviewerId");

-- AddForeignKey
ALTER TABLE "Change_Request" ADD CONSTRAINT "Change_Request_currentReviewId_fkey" FOREIGN KEY ("currentReviewId") REFERENCES "Change_Request_Review"("changeRequestReviewId") ON DELETE SET NULL ON UPDATE CASCADE;