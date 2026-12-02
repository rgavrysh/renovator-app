import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAreaSqmToProjects1772500000000 implements MigrationInterface {
  name = 'AddAreaSqmToProjects1772500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "projects" ADD COLUMN "area_sqm" numeric(10,2)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "projects" DROP COLUMN "area_sqm"`);
  }
}
