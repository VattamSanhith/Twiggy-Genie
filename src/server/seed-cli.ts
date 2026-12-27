import { initDb, seedCatalogIfNeeded } from './db.js';
import { seedDemoUsers } from './auth.js';

const db = initDb();
const counts = seedCatalogIfNeeded(db, true);
seedDemoUsers(db);
console.log(`Seeded Twiggy Genie database: ${counts.restaurants} restaurants, ${counts.dishes} dishes, and demo users.`);
