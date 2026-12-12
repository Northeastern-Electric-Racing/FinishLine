-- AlterEnum
ALTER TYPE "Graph_Type" ADD VALUE 'ATTENDANCE_BY_COUNT';

-- CreateTable
CREATE TABLE "_graphTeams" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_graphTeams_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_graphTeams_B_index" ON "_graphTeams"("B");

-- AddForeignKey
ALTER TABLE "_graphTeams" ADD CONSTRAINT "_graphTeams_A_fkey" FOREIGN KEY ("A") REFERENCES "Graph"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_graphTeams" ADD CONSTRAINT "_graphTeams_B_fkey" FOREIGN KEY ("B") REFERENCES "Team"("teamId") ON DELETE CASCADE ON UPDATE CASCADE;
