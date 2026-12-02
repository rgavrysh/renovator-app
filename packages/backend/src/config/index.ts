import dotenv from 'dotenv';

dotenv.config();

interface Config {
  server: {
    port: number;
    nodeEnv: string;
  };
  database: {
    url: string;
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
  };
  keycloak: {
    url: string;
    publicUrl: string;
    realm: string;
    clientId: string;
    clientSecret: string;
  };
  google: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  };
  tokenEncryption: {
    key: string;
  };
  sentry: {
    dsn: string;
    environment: string;
  };
  fileStorage: {
    baseUrl: string;
    secret: string;
    storagePath: string;
  };
  /**
   * Plain config flag (not Unleash) gating the reporting endpoints.
   * Enabled by default. Kill switch: set REPORTS_ENABLED to exactly the string "false"
   * to disable (the router is then not mounted and /api/reports/* returns 404). Every
   * other value, including unset, empty, "FALSE", "0" and "off", leaves reports enabled.
   */
  reports: {
    enabled: boolean;
  };
}

const config: Config = {
  server: {
    port: parseInt(process.env.PORT || '4000', 10),
    nodeEnv: process.env.NODE_ENV || 'development',
  },
  database: {
    url: process.env.DATABASE_URL || '',
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    name: process.env.DATABASE_NAME || 'renovator',
    user: process.env.DATABASE_USER || 'renovator',
    password: process.env.DATABASE_PASSWORD || 'renovator123',
  },
  keycloak: {
    url: process.env.KEYCLOAK_URL || 'http://localhost:8080',
    publicUrl: process.env.KEYCLOAK_PUBLIC_URL || process.env.KEYCLOAK_URL || 'http://localhost:8080',
    realm: process.env.KEYCLOAK_REALM || 'renovator',
    clientId: process.env.KEYCLOAK_CLIENT_ID || 'renovator-app',
    clientSecret: process.env.KEYCLOAK_CLIENT_SECRET || '',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:4000/api/google/callback',
  },
  tokenEncryption: {
    key: process.env.TOKEN_ENCRYPTION_KEY || '',
  },
  sentry: {
    dsn: process.env.SENTRY_DSN || '',
    environment: process.env.SENTRY_ENVIRONMENT || 'development',
  },
  fileStorage: {
    baseUrl: process.env.FILE_STORAGE_BASE_URL || 'http://localhost:4000/files',
    secret: process.env.FILE_STORAGE_SECRET || 'default-secret-change-in-production',
    storagePath: process.env.FILE_STORAGE_PATH || './uploads',
  },
  reports: {
    enabled: process.env.REPORTS_ENABLED !== 'false',
  },
};

export default config;
