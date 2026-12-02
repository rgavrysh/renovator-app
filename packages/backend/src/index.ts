import express, { Request, Response } from 'express';
import path from 'path';
import cors from 'cors';
import config from './config';
import { initSentry, Sentry } from './utils/sentry';
import { initializeDatabase } from './config/database';
import { authenticate } from './middleware';
import authRoutes from './routes/auth';
import projectRoutes from './routes/projects';
import milestoneRoutes from './routes/milestones';
import taskRoutes from './routes/tasks';
import budgetRoutes from './routes/budgets';
import documentRoutes from './routes/documents';
import photoRoutes from './routes/photos';
import resourceRoutes from './routes/resources';
import googleRoutes from './routes/google';
import reportRoutes from './routes/reports';

// Initialize Sentry
initSentry();

const app = express();

// Sentry request handler must be the first middleware
app.use(Sentry.Handlers.requestHandler());
app.use(Sentry.Handlers.tracingHandler());

// CORS configuration
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files at /files (documents, photos, thumbnails)
const uploadsPath = path.resolve(config.fileStorage.storagePath);
app.use('/files', express.static(uploadsPath));

// Health check endpoint (public)
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Example protected route
app.get('/api/me', authenticate, (req: Request, res: Response) => {
  res.json({ user: req.user });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/projects', milestoneRoutes);
app.use('/api/milestones', milestoneRoutes);
app.use('/api/projects', taskRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api', taskRoutes); // For /api/work-items routes
app.use('/api/projects', budgetRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api', budgetRoutes); // For /api/budget-items routes
app.use('/api/projects', documentRoutes);
app.use('/api', documentRoutes); // For /api/documents routes
app.use('/api/projects', photoRoutes);
app.use('/api', photoRoutes); // For /api/photos routes
app.use('/api', resourceRoutes); // For /api/resources and /api/suppliers routes
app.use('/api/google', googleRoutes); // Google Drive OAuth routes
if (config.reports.enabled) {
  app.use('/api/reports', reportRoutes); // Reporting endpoints (disabled unless REPORTS_ENABLED=true)
}

// Sentry error handler must be before any other error middleware
app.use(Sentry.Handlers.errorHandler());

// Error handling middleware
app.use((err: Error, _req: Request, res: Response, _next: any) => {
  console.error('Error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
const PORT = config.server.port;

const startServer = async () => {
  try {
    // Initialize database connection
    await initializeDatabase();
    
    // Start Express server
    app.listen(PORT, () => {
      console.log(`Backend server running on port ${PORT}`);
      console.log(`Environment: ${config.server.nodeEnv}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
