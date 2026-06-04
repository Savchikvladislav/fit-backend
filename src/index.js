const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const db = require('./config/db');

const app = express();
const PORT = process.env.PORT || 5000;

// ============================================
// МИДЛВАРЫ
// ============================================
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

// Логгер запросов
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} | ${req.method} ${req.url}`);
    next();
});

// ============================================
// ТЕСТОВЫЙ МАРШРУТ
// ============================================
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        message: 'Сервер работает!',
        timestamp: new Date().toISOString()
    });
});

// ============================================
// РЕГИСТРАЦИЯ
// ============================================
app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body;

    console.log('📝 Регистрация:', { email, name });

    try {
        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Все поля обязательны'
            });
        }

        // Проверка существующего пользователя
        const existingUser = await db.query(
            'SELECT id FROM users WHERE email = $1',
            [email]
        );

        if (existingUser.rows.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Пользователь с таким email уже существует'
            });
        }

        // Хеширование пароля
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // Создание пользователя
        const newUser = await db.query(
            'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
            [name, email, passwordHash]
        );

        console.log('✅ Сохранённый пользователь:', newUser.rows[0]);  

        const user = newUser.rows[0];

        // Генерация JWT токена
        const token = jwt.sign(
            { userId: user.id, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN }
        );

        res.status(201).json({
            success: true,
            message: 'Регистрация успешна!',
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email
            }
        });

    } catch (error) {
        console.error('Ошибка регистрации:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера при регистрации'
        });
    }
});

/*app.post('/api/fix-usernames', async (req, res) => {
    // Обновляем всех пользователей, у кого name = 'Пользователь' или пусто
    await db.query(
        "UPDATE users SET name = CONCAT('user_', id) WHERE name IS NULL OR name = '' OR name = 'Пользователь'"
    );
    res.json({ success: true, message: 'Имена обновлены' });
});*/


// ============================================
// ВХОД
// ============================================
app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;

    console.log('🔑 Попытка входа:', email);

    try {
        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email и пароль обязательны'
            });
        }

        const userResult = await db.query(
            'SELECT id, name, email, password_hash FROM users WHERE email = $1',
            [email]
        );

        if (userResult.rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'Неверный email или пароль'
            });
        }

        const user = userResult.rows[0];
        const isValid = await bcrypt.compare(password, user.password_hash);

        if (!isValid) {
            return res.status(401).json({
                success: false,
                message: 'Неверный email или пароль'
            });
        }

        const token = jwt.sign(
            { userId: user.id, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN }
        );

        res.json({
            success: true,
            message: 'Вход выполнен успешно!',
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email
            }
        });

    } catch (error) {
        console.error('Ошибка входа:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера при входе'
        });
    }
});

// ============================================
// МИДЛВАР ДЛЯ ПРОВЕРКИ ТОКЕНА
// ============================================
const verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Токен не предоставлен'
        });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: 'Недействительный или просроченный токен'
        });
    }
};

// ============================================
// ПОЛУЧЕНИЕ ПРОФИЛЯ
// ============================================
app.get('/api/auth/profile', verifyToken, async (req, res) => {
    try {
        const userResult = await db.query(
            'SELECT id, name, email, created_at FROM users WHERE id = $1',
            [req.user.userId]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Пользователь не найден'
            });
        }

        const user = userResult.rows[0];

        res.json({
            success: true,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                createdAt: user.created_at
            }
        });

    } catch (error) {
        console.error('Ошибка профиля:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// ПОЛУЧЕНИЕ СПИСКА СОБЫТИЙ
// ============================================
app.get('/api/events', verifyToken, async (req, res) => {
    const { type, radius, lat, lng, search } = req.query;
    const userId = req.user.userId;

    let query = `
        SELECT e.*, 
               COALESCE(array_agg(DISTINCT ep.user_id) FILTER (WHERE ep.user_id IS NOT NULL), '{}') as participants,
               EXISTS(SELECT 1 FROM event_participants WHERE event_id = e.id AND user_id = $1) as is_participant
        FROM events e
        LEFT JOIN event_participants ep ON e.id = ep.event_id
    `;
    let conditions = [];
    let params = [userId];
    let paramIndex = 2;

    if (type && type !== 'all') {
        conditions.push(`e.type = $${paramIndex}`);
        params.push(type);
        paramIndex++;
    }

    if (search && search.trim().length > 0) {
        conditions.push(`e.title ILIKE $${paramIndex}`);
        params.push(`%${search.trim()}%`);
        paramIndex++;
    }

    if (radius && lat && lng) {
        const maxDistance = parseFloat(radius);
        conditions.push(`(6371 * acos(cos(radians($${paramIndex})) * cos(radians(e.latitude)) * cos(radians(e.longitude) - radians($${paramIndex + 1})) + sin(radians($${paramIndex})) * sin(radians(e.latitude)))) <= $${paramIndex + 2}`);
        params.push(parseFloat(lat), parseFloat(lng), maxDistance);
        paramIndex += 3;
    }

    if (conditions.length > 0) {
        query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' GROUP BY e.id ORDER BY e.date ASC';

    try {
        const result = await db.query(query, params);
        
        const events = result.rows.map(event => ({
            id: event.id,
            title: event.title,
            description: event.description,
            type: event.type,
            location: {
                lat: parseFloat(event.latitude),
                lng: parseFloat(event.longitude),
                address: event.address
            },
            date: event.date,
            participants: event.participants || [],
            maxParticipants: event.max_participants,
            createdBy: event.created_by,
            createdAt: event.created_at,
            isParticipant: event.is_participant
        }));

        res.json({
            success: true,
            count: events.length,
            events
        });

    } catch (error) {
        console.error('Ошибка получения событий:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// СОЗДАНИЕ СОБЫТИЯ
// ============================================
app.post('/api/events', verifyToken, async (req, res) => {
    const { title, description, type, location, date, maxParticipants } = req.body;
    const userId = req.user.userId;

    console.log('📅 Создание события:', { title, type });

    try {
        if (!title || !location || !date) {
            return res.status(400).json({
                success: false,
                message: 'Не заполнены обязательные поля'
            });
        }

        const result = await db.query(
            `INSERT INTO events (title, description, type, latitude, longitude, address, date, max_participants, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id, title, description, type, latitude, longitude, address, date, max_participants, created_by, created_at`,
            [title, description || '', type || 'other', location.lat, location.lng, location.address || `📍 ${location.lat}, ${location.lng}`, date, maxParticipants || 10, userId]
        );

        const newEvent = result.rows[0];

        // Добавляем создателя как участника
        await db.query(
            'INSERT INTO event_participants (event_id, user_id) VALUES ($1, $2)',
            [newEvent.id, userId]
        );

        res.status(201).json({
            success: true,
            message: 'Событие успешно создано',
            event: {
                id: newEvent.id,
                title: newEvent.title,
                description: newEvent.description,
                type: newEvent.type,
                location: {
                    lat: parseFloat(newEvent.latitude),
                    lng: parseFloat(newEvent.longitude),
                    address: newEvent.address
                },
                date: newEvent.date,
                participants: [userId],
                maxParticipants: newEvent.max_participants,
                createdBy: newEvent.created_by,
                createdAt: newEvent.created_at
            }
        });

    } catch (error) {
        console.error('Ошибка создания события:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера при создании события'
        });
    }
    console.log('✅ Создано событие:', { 
    id: newEvent.id, 
    created_by: newEvent.created_by,
    userId: userId 
    });
    console.log('✅ Создано, created_by:', result.rows[0].created_by);  // ← добавить
});

// ============================================
// ОБНОВЛЕНИЕ СОБЫТИЯ
// ============================================
app.put('/api/events/:id', verifyToken, async (req, res) => {
    const eventId = parseInt(req.params.id);
    const { title, description, type, location, date, maxParticipants } = req.body;
    const userId = req.user.userId;

    try {
        const event = await db.query('SELECT * FROM events WHERE id = $1', [eventId]);

        if (event.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Событие не найдено'
            });
        }

        if (event.rows[0].created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Вы не можете редактировать это событие'
            });
        }

        const updates = [];
        const params = [];
        let paramIndex = 1;

        if (title) {
            updates.push(`title = $${paramIndex}`);
            params.push(title);
            paramIndex++;
        }
        if (description !== undefined) {
            updates.push(`description = $${paramIndex}`);
            params.push(description);
            paramIndex++;
        }
        if (type) {
            updates.push(`type = $${paramIndex}`);
            params.push(type);
            paramIndex++;
        }
        if (location) {
            updates.push(`latitude = $${paramIndex}, longitude = $${paramIndex + 1}, address = $${paramIndex + 2}`);
            params.push(location.lat, location.lng, location.address);
            paramIndex += 3;
        }
        if (date) {
            updates.push(`date = $${paramIndex}`);
            params.push(date);
            paramIndex++;
        }
        if (maxParticipants) {
            updates.push(`max_participants = $${paramIndex}`);
            params.push(maxParticipants);
            paramIndex++;
        }

        updates.push(`updated_at = CURRENT_TIMESTAMP`);
        params.push(eventId);

        await db.query(
            `UPDATE events SET ${updates.join(', ')} WHERE id = $${paramIndex}`,
            params
        );

        res.json({
            success: true,
            message: 'Событие обновлено'
        });

    } catch (error) {
        console.error('Ошибка обновления события:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// УДАЛЕНИЕ СОБЫТИЯ
// ============================================
app.delete('/api/events/:id', verifyToken, async (req, res) => {
    const eventId = parseInt(req.params.id);
    const userId = req.user.userId;

    try {
        const event = await db.query('SELECT * FROM events WHERE id = $1', [eventId]);

        if (event.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Событие не найдено'
            });
        }

        if (event.rows[0].created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Вы не можете удалить это событие'
            });
        }

        await db.query('DELETE FROM events WHERE id = $1', [eventId]);

        res.json({
            success: true,
            message: 'Событие удалено'
        });

    } catch (error) {
        console.error('Ошибка удаления события:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// ПРИСОЕДИНЕНИЕ К СОБЫТИЮ
// ============================================
app.post('/api/events/:id/join', verifyToken, async (req, res) => {
    const eventId = parseInt(req.params.id);
    const userId = req.user.userId;

    try {
        const event = await db.query(
            'SELECT max_participants, created_by FROM events WHERE id = $1',
            [eventId]
        );

        if (event.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Событие не найдено'
            });
        }

        const participants = await db.query(
            'SELECT COUNT(*) FROM event_participants WHERE event_id = $1',
            [eventId]
        );

        if (participants.rows[0].count >= event.rows[0].max_participants) {
            return res.status(400).json({
                success: false,
                message: 'Достигнуто максимальное количество участников'
            });
        }

        await db.query(
            'INSERT INTO event_participants (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [eventId, userId]
        );

        res.json({
            success: true,
            message: 'Вы присоединились к событию'
        });

    } catch (error) {
        console.error('Ошибка присоединения:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// ВЫХОД ИЗ СОБЫТИЯ
// ============================================
app.post('/api/events/:id/leave', verifyToken, async (req, res) => {
    const eventId = parseInt(req.params.id);
    const userId = req.user.userId;

    try {
        const event = await db.query('SELECT created_by FROM events WHERE id = $1', [eventId]);

        if (event.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Событие не найдено'
            });
        }

        if (event.rows[0].created_by === userId) {
            return res.status(400).json({
                success: false,
                message: 'Создатель не может выйти из события'
            });
        }

        await db.query(
            'DELETE FROM event_participants WHERE event_id = $1 AND user_id = $2',
            [eventId, userId]
        );

        res.json({
            success: true,
            message: 'Вы вышли из события'
        });

    } catch (error) {
        console.error('Ошибка выхода из события:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// ПОЛУЧЕНИЕ СООБЩЕНИЙ ЧАТА
// ============================================
app.get('/api/events/:id/messages', verifyToken, async (req, res) => {
    const eventId = parseInt(req.params.id);
    const userId = req.user.userId;

    try {
        const event = await db.query('SELECT id FROM events WHERE id = $1', [eventId]);

        if (event.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Событие не найдено'
            });
        }

        const participant = await db.query(
            'SELECT * FROM event_participants WHERE event_id = $1 AND user_id = $2',
            [eventId, userId]
        );

        if (participant.rows.length === 0 && event.rows[0].created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Вы не участвуете в этом событии'
            });
        }

        const messages = await db.query(
            `SELECT id, user_id, user_name, text, is_created_by_event as "isCreator", created_at as timestamp
             FROM event_messages
             WHERE event_id = $1
             ORDER BY created_at ASC`,
            [eventId]
        );

        res.json({
            success: true,
            messages: messages.rows
        });

    } catch (error) {
        console.error('Ошибка получения сообщений:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// ОТПРАВКА СООБЩЕНИЯ
// ============================================
app.post('/api/events/:id/messages', verifyToken, async (req, res) => {
    const eventId = parseInt(req.params.id);
    const { text } = req.body;
    const userId = req.user.userId;

    console.log(`📝 Отправка сообщения в событие ${eventId} от пользователя ${userId}`);

    try {
        const event = await db.query(
            'SELECT id, created_by FROM events WHERE id = $1',
            [eventId]
        );

        if (event.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Событие не найдено'
            });
        }

        const participant = await db.query(
            'SELECT * FROM event_participants WHERE event_id = $1 AND user_id = $2',
            [eventId, userId]
        );

        if (participant.rows.length === 0 && event.rows[0].created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Вы должны присоединиться к событию, чтобы писать в чат'
            });
        }

        if (!text || text.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Сообщение не может быть пустым'
            });
        }

        const userResult = await db.query('SELECT name FROM users WHERE id = $1', [userId]);
        console.log('👤 Найден пользователь:', userResult.rows[0]);  
        const userName = userResult.rows[0]?.name || 'Пользователь';
        console.log('📛 Имя для сообщения:', userName);
        const isCreator = event.rows[0].created_by === userId;

        const result = await db.query(
            `INSERT INTO event_messages (event_id, user_id, user_name, text, is_created_by_event)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, user_id, user_name, text, is_created_by_event as "isCreator", created_at as timestamp`,
            [eventId, userId, userName, text.trim(), isCreator]
        );

        res.status(201).json({
            success: true,
            message: result.rows[0]
        });

    } catch (error) {
        console.error('Ошибка отправки сообщения:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера'
        });
    }
});

// ============================================
// ОБРАБОТКА 404
// ============================================
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Маршрут не найден',
        path: req.url
    });
});

// ============================================
// ЗАПУСК СЕРВЕРА
// ============================================
app.listen(PORT, () => {
    console.log('='.repeat(50));
    console.log(`✅ Сервер запущен на http://localhost:${PORT}`);
    console.log(`🩺 Health: GET /api/health`);
    console.log(`📝 Register: POST /api/auth/register`);
    console.log(`🔑 Login: POST /api/auth/login`);
    console.log(`👤 Profile: GET /api/auth/profile`);
    console.log(`📋 Events: GET /api/events`);
    console.log(`➕ Create Event: POST /api/events`);
    console.log(`✏️ Update Event: PUT /api/events/:id`);
    console.log(`🗑️ Delete Event: DELETE /api/events/:id`);
    console.log(`🤝 Join Event: POST /api/events/:id/join`);
    console.log(`🚪 Leave Event: POST /api/events/:id/leave`);
    console.log(`💬 Messages: GET /api/events/:id/messages`);
    console.log(`📤 Send Message: POST /api/events/:id/messages`);
    console.log('='.repeat(50));
});