require('dotenv').config();

const parseBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const sslEnabled = parseBool(process.env.DB_SSL);
const sslCaBase64 = process.env.DB_SSL_CA_BASE64
  ? process.env.DB_SSL_CA_BASE64.replace(/\s+/g, '')
  : '';
const sslCa = sslCaBase64 ? Buffer.from(sslCaBase64, 'base64') : undefined;

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '4000', 10),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    database: process.env.DB_NAME || process.env.DB_DATABASE || 'jxb_mr',
    user: process.env.DB_USER || process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    ssl: sslEnabled
      ? {
          rejectUnauthorized: parseBool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true),
          ...(sslCa ? { ca: sslCa } : {}),
        }
      : undefined,
    connectionLimit: parseInt(process.env.DB_POOL_LIMIT || '2', 10),
    connectTimeout: parseInt(process.env.DB_CONNECT_TIMEOUT || '10000', 10),
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  },
};

module.exports = env;
