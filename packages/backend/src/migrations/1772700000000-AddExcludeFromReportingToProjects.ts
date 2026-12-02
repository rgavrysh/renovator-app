import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExcludeFromReportingToProjects1772700000000 implements MigrationInterface {
  name = 'AddExcludeFromReportingToProjects1772700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "projects" ADD COLUMN "exclude_from_reporting" boolean NOT NULL DEFAULT false`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "projects" DROP COLUMN "exclude_from_reporting"`);
  }
}
