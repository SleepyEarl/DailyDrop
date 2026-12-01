require('dotenv').config();

const supabasePublishableKey =
  process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabaseSecretKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

const required = [
  'DATABASE_URL',
  'SUPABASE_URL',
];
for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

if (!supabasePublishableKey) {
  throw new Error(
    'Missing required environment variable: SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY)'
  );
}

if (!supabaseSecretKey) {
  throw new Error(
    'Missing required environment variable: SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)'
  );
}

module.exports = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseSecretKey,
  supabasePublishableKey,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  mayaPublicKey: process.env.MAYA_PUBLIC_KEY || '',
  mayaSecretKey: process.env.MAYA_SECRET_KEY || '',
  mayaWebhookSecret: process.env.MAYA_WEBHOOK_SECRET || 'dev-webhook-secret',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};