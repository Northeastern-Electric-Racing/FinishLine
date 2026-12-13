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

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "Change_Request"("crId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_wbsProposedChangesId_fkey" FOREIGN KEY ("wbsProposedChangesId") REFERENCES "Wbs_Proposed_Changes"("wbsProposedChangesId") ON DELETE SET NULL ON UPDATE CASCADE;