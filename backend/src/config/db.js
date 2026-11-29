const { Pool } = require('pg');
const env = require('./env');

class DatabaseSingleton {
  constructor() {
    if (!DatabaseSingleton.instance) {
      this.pool = new Pool({
        connectionString: env.databaseUrl,
        ssl: env.nodeEnv === 'production' || env.databaseUrl.includes('supabase')
          ? { rejectUnauthorized: false }
          : false,
      });
      DatabaseSingleton.instance = this;
    }
    return DatabaseSingleton.instance;
  }

  query(text, params) {
    return this.pool.query(text, params);
  }

  async getClient() {
    return this.pool.connect();
  }
}

module.exports = new DatabaseSingleton();