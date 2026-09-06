import 'dotenv/config';
import { AppDataSource } from '../../config/database';
import { seedRomanDemoData } from './seed-roman-demo';

async function run() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    await seedRomanDemoData(AppDataSource);

    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }

    process.exit(0);
  } catch (error) {
    console.error('Error seeding roman demo data:', error);
    process.exit(1);
  }
}

run();
