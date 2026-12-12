-- CreateTable
CREATE TABLE "Change_Request_Review" (
    "changeRequestReviewId" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "reviewNotes" TEXT,
    "dateReviewed" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Change_Request_Review_pkey" PRIMARY KEY ("changeRequestReviewId")
);

-- CreateIndex
CREATE INDEX "Change_Request_Review_changeRequestId_idx" ON "Change_Request_Review"("changeRequestId");

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "Change_Request"("crId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change_Request_Review" ADD CONSTRAINT "Change_Request_Review_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;
