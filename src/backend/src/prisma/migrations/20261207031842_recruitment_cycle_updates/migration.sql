-- AlterTable
ALTER TABLE "Recruitment_Cycle" ADD COLUMN     "activeNewMembers" INTEGER,
ADD COLUMN     "retainedMembers" INTEGER;

-- AlterTable
ALTER TABLE "Recruitment_Division_Count" ADD COLUMN     "retainedMembers" INTEGER;
