const fs = require('fs');
const path = require('path');
const db = require('../src/config/db');

async function setupDatabase() {
  let client;
  let transactionStarted = false;
  try {
    client = await db.getClient();
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query(
      fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8')
    );
    await client.query(
      fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8')
    );
    await client.query('COMMIT');
    transactionStarted = false;
    console.log('DailyDrop schema is ready and starter catalog data is seeded.');
  } catch (error) {
    if (client && transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Database setup rollback failed:', rollbackError.message);
      }
    }
    throw error;
  } finally {
    if (client) client.release();
    await db.pool.end();
  }
}

setupDatabase().catch((error) => {
  console.error('Database setup failed:', error.message);
  process.exitCode = 1;
});
