import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExpenseDateToBudgetItems1772600000000 implements MigrationInterface {
  name = 'AddExpenseDateToBudgetItems1772600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "budget_items" ADD COLUMN "expense_date" date`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "budget_items" DROP COLUMN "expense_date"`);
  }
}
