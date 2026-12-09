import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import connectDB from './config/db.js';
import adminAuthRoutes from './routes/adminAuthRoutes.js';
import adminCmsRoutes from './routes/adminCmsRoutes.js';
import adminDashboardRoutes from './routes/adminDashboardRoutes.js';
import adminReservationRoutes from './routes/adminReservationRoutes.js';
import adminSeatRoutes from './routes/adminSeatRoutes.js';
import authRoutes from './routes/authRoutes.js';
import foodRoutes from './routes/foodRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import reservationRoutes from './routes/reservationRoutes.js';
import logger from './utils/logger.js';

dotenv.config();
connectDB();

const app = express();
const httpServer = createServer(app);

const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    process.env.PUBLIC_URL,
    process.env.ADMIN_URL,
].filter(Boolean);

const io = new Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    },
});

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json());

app.use((req, _res, next) => {
    req.io = io;
    next();
});

app.use('/api/public', publicRoutes);
app.use('/api/admin/auth', adminAuthRoutes);
app.use('/api/admin/reservations', adminReservationRoutes);
app.use('/api/admin', adminDashboardRoutes);
app.use('/api/admin', adminSeatRoutes);
app.use('/api/admin', adminCmsRoutes);

app.use('/api/auth', authRoutes);
app.use('/api/food', foodRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/orders', orderRoutes);

app.get('/', (_req, res) => {
    res.send('Reservation & Restaurant API is running...');
});

io.on('connection', (socket) => {
    logger.info(`Client connected: ${socket.id}`);
    socket.on('disconnect', () => {
        logger.info(`Client disconnected: ${socket.id}`);
    });
});

const PORT = process.env.PORT || 5000;
httpServer.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        logger.error(`Port ${PORT} is already in use. Close the existing server or set a different PORT in .env.`);
        process.exit(1);
    }
    logger.error(`Server error: ${error.message}`);
    process.exit(1);
});
httpServer.listen(PORT, () => logger.info(`Server running on port ${PORT}`));

