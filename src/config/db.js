const { Pool } = require('pg');
require('dotenv').config();

// Определяем, в какой среде работаем
const isProduction = process.env.NODE_ENV === 'production';

let poolConfig;

if (isProduction) {
  // Railway предоставляет отдельные переменные, собираем из них строку подключения
  poolConfig = {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: {
      rejectUnauthorized: false  // Railway требует SSL
    }
  };
} else {
  // Локальная разработка
  poolConfig = {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || 'fit_activity',
    user: process.env.DB_USER || 'fit_user1',
    password: process.env.DB_PASSWORD || 'fit_parol_123',
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
  };
}

const pool = new Pool(poolConfig);

// Проверка подключения
pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ Ошибка подключения к PostgreSQL:', err.message);
    return;
  }
  console.log('✅ Успешное подключение к PostgreSQL');
  release();
});

// Обработка ошибок пула
pool.on('error', (err) => {
  console.error('❌ Неожиданная ошибка пула PostgreSQL:', err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  getClient: () => pool.connect(),
  pool
};