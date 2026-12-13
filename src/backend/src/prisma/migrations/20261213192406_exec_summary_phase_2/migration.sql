-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "newMemberSignUps" INTEGER;

-- AlterTable
ALTER TABLE "Recruitment_Cycle" ADD COLUMN     "activeNewMembers" INTEGER,
ADD COLUMN     "retainedMembers" INTEGER;

-- AlterTable
ALTER TABLE "Recruitment_Division_Count" ADD COLUMN     "retainedMembers" INTEGER;
