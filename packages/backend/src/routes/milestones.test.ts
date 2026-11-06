import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { Express } from 'express';
import { AppDataSource } from '../config/database';
import { MilestoneService } from '../services/MilestoneService';
import { ProjectService } from '../services/ProjectService';
import { MilestoneStatus } from '../entities/Milestone';
import { User } from '../entities/User';
import { Project } from '../entities/Project';
import { Milestone } from '../entities/Milestone';

// The HTTP-level tests below keep the real `authenticate` middleware, services and database;
// only the token backend is faked. A bearer token is mapped to a user id by `tokenUsers`.
const tokenUsers = vi.hoisted((): Record<string, string> => ({}));

vi.mock('../services/AuthService', () => ({
  AuthService: vi.fn().mockImplementation(() => ({
    validateAccessToken: async (token: string) => ({ valid: token in tokenUsers }),
    getUserFromToken: async (token: string) =>
      token in tokenUsers ? { id: tokenUsers[token] } : null,
  })),
}));

describe('Milestone Routes Integration', () => {
  let milestoneService: MilestoneService;
  let projectService: ProjectService;
  let testUserId: string;
  let testProjectId: string;

  beforeAll(async () => {
    // Initialize database
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Create test user (or find existing one)
    const userRepo = AppDataSource.getRepository(User);
    let testUser = await userRepo.findOne({
      where: { email: 'test-milestone-routes@example.com' },
    });

    if (!testUser) {
      testUser = userRepo.create({
        email: 'test-milestone-routes@example.com',
        firstName: 'Test',
        lastName: 'User',
        idpUserId: 'test-idp-user-milestone-routes',
      });
      testUser = await userRepo.save(testUser);
    }
    
    testUserId = testUser.id;

    milestoneService = new MilestoneService();
    projectService = new ProjectService();
  });

  afterAll(async () => {
    // Clean up projects first, then test user
    if (testUserId) {
      const projectRepo = AppDataSource.getRepository(Project);
      await projectRepo.delete({ ownerId: testUserId });
      
      const userRepo = AppDataSource.getRepository(User);
      await userRepo.delete({ id: testUserId });
    }

    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  });

  beforeEach(async () => {
    // Clean up projects before each test (milestones will cascade delete)
    const projectRepo = AppDataSource.getRepository(Project);
    await projectRepo.delete({ ownerId: testUserId });

    // Create a test project for milestone tests
    const project = await projectService.createProject({
      name: 'Test Project',
      clientName: 'Test Client',
      startDate: new Date('2024-01-01'),
      estimatedEndDate: new Date('2024-12-31'),
      ownerId: testUserId,
    });
    testProjectId = project.id;
  });

  describe('Milestone CRUD Operations', () => {
    it('should create a new milestone with valid data', async () => {
      const milestoneData = {
        projectId: testProjectId,
        name: 'Foundation Complete',
        description: 'Complete foundation work',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      };

      const milestone = await milestoneService.createMilestone(milestoneData);

      expect(milestone).toMatchObject({
        name: milestoneData.name,
        description: milestoneData.description,
        orderIndex: milestoneData.orderIndex,
        status: MilestoneStatus.NOT_STARTED,
      });
      expect(milestone.id).toBeDefined();
      expect(milestone.projectId).toBe(testProjectId);
    });

    it('should list all milestones for a project', async () => {
      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone 1',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone 2',
        targetDate: new Date('2024-06-01'),
        orderIndex: 2,
      });

      const milestones = await milestoneService.listMilestones(testProjectId);

      expect(milestones).toHaveLength(2);
      expect(milestones[0].name).toBe('Milestone 1');
      expect(milestones[1].name).toBe('Milestone 2');
    });

    it('should list milestones in chronological order', async () => {
      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Later Milestone',
        targetDate: new Date('2024-06-01'),
        orderIndex: 2,
      });

      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Earlier Milestone',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      const milestones = await milestoneService.listMilestones(testProjectId);

      expect(milestones).toHaveLength(2);
      expect(milestones[0].name).toBe('Earlier Milestone');
      expect(milestones[1].name).toBe('Later Milestone');
    });

    it('should get a specific milestone by ID', async () => {
      const created = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Test Milestone',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      const milestone = await milestoneService.getMilestone(created.id);

      expect(milestone.id).toBe(created.id);
      expect(milestone.name).toBe('Test Milestone');
    });

    it('should update a milestone', async () => {
      const created = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Original Name',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      const updated = await milestoneService.updateMilestone(created.id, {
        name: 'Updated Name',
        description: 'New description',
      });

      expect(updated.name).toBe('Updated Name');
      expect(updated.description).toBe('New description');
    });

    it('should delete a milestone', async () => {
      const created = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'To Delete',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      await milestoneService.deleteMilestone(created.id);

      await expect(milestoneService.getMilestone(created.id)).rejects.toThrow('Milestone not found');
    });

    it('should complete a milestone', async () => {
      const created = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'To Complete',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      const completed = await milestoneService.completeMilestone(created.id);

      expect(completed.status).toBe(MilestoneStatus.COMPLETED);
      expect(completed.completedDate).toBeDefined();
    });

    it('should throw error when milestone does not exist', async () => {
      await expect(
        milestoneService.getMilestone('00000000-0000-0000-0000-000000000000')
      ).rejects.toThrow('Milestone not found');
    });

    it('should throw error when updating non-existent milestone', async () => {
      await expect(
        milestoneService.updateMilestone('00000000-0000-0000-0000-000000000000', {
          name: 'Updated',
        })
      ).rejects.toThrow('Milestone not found');
    });

    it('should throw error when deleting non-existent milestone', async () => {
      await expect(
        milestoneService.deleteMilestone('00000000-0000-0000-0000-000000000000')
      ).rejects.toThrow('Milestone not found');
    });
  });

  describe('Milestone Status and Progress', () => {
    it('should create milestone with default NOT_STARTED status', async () => {
      const milestone = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'New Milestone',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      expect(milestone.status).toBe(MilestoneStatus.NOT_STARTED);
    });

    it('should allow creating milestone with specific status', async () => {
      const milestone = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'In Progress Milestone',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
        status: MilestoneStatus.IN_PROGRESS,
      });

      expect(milestone.status).toBe(MilestoneStatus.IN_PROGRESS);
    });

    it('should update milestone status', async () => {
      const created = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      const updated = await milestoneService.updateMilestone(created.id, {
        status: MilestoneStatus.IN_PROGRESS,
      });

      expect(updated.status).toBe(MilestoneStatus.IN_PROGRESS);
    });

    it('should set completedDate when completing milestone', async () => {
      const created = await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
      });

      const beforeComplete = new Date();
      const completed = await milestoneService.completeMilestone(created.id);
      const afterComplete = new Date();

      expect(completed.completedDate).toBeDefined();
      expect(completed.completedDate!.getTime()).toBeGreaterThanOrEqual(beforeComplete.getTime());
      expect(completed.completedDate!.getTime()).toBeLessThanOrEqual(afterComplete.getTime());
    });
  });

  describe('Project Timeline', () => {
    it('should calculate project progress based on completed milestones', async () => {
      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone 1',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
        status: MilestoneStatus.COMPLETED,
      });

      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone 2',
        targetDate: new Date('2024-06-01'),
        orderIndex: 2,
      });

      const progress = await milestoneService.calculateProgress(testProjectId);

      expect(progress).toBe(50);
    });

    it('should return 0 progress when no milestones exist', async () => {
      const progress = await milestoneService.calculateProgress(testProjectId);

      expect(progress).toBe(0);
    });

    it('should return 100 progress when all milestones are completed', async () => {
      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone 1',
        targetDate: new Date('2024-03-01'),
        orderIndex: 1,
        status: MilestoneStatus.COMPLETED,
      });

      await milestoneService.createMilestone({
        projectId: testProjectId,
        name: 'Milestone 2',
        targetDate: new Date('2024-06-01'),
        orderIndex: 2,
        status: MilestoneStatus.COMPLETED,
      });

      const progress = await milestoneService.calculateProgress(testProjectId);

      expect(progress).toBe(100);
    });
  });

  describe('GET /api/projects/:projectId/timeline and /progress (HTTP)', () => {
    const OWNER_TOKEN = 'token-owner';
    const OTHER_TOKEN = 'token-other';
    const UNKNOWN_PROJECT_ID = '00000000-0000-4000-8000-000000000000';

    let otherUserId: string;
    let app: Express;

    // Mounted exactly as index.ts mounts them (same order), minus auth/google/reports,
    // so the collision checks run against the real overlapping prefixes.
    const buildApp = async (): Promise<Express> => {
      const [projects, milestones, tasks, budgets, documents, photos, resources] =
        await Promise.all([
          import('./projects'),
          import('./milestones'),
          import('./tasks'),
          import('./budgets'),
          import('./documents'),
          import('./photos'),
          import('./resources'),
        ]);
      const instance = express();
      instance.use(express.json());
      instance.use('/api/projects', projects.default);
      instance.use('/api/projects', milestones.default);
      instance.use('/api/milestones', milestones.default);
      instance.use('/api/projects', tasks.default);
      instance.use('/api/tasks', tasks.default);
      instance.use('/api', tasks.default);
      instance.use('/api/projects', budgets.default);
      instance.use('/api/budgets', budgets.default);
      instance.use('/api', budgets.default);
      instance.use('/api/projects', documents.default);
      instance.use('/api', documents.default);
      instance.use('/api/projects', photos.default);
      instance.use('/api', photos.default);
      instance.use('/api', resources.default);
      return instance;
    };

    const get = (path: string, token: string = OWNER_TOKEN) =>
      request(app).get(path).set('Authorization', `Bearer ${token}`);

    beforeAll(async () => {
      const userRepo = AppDataSource.getRepository(User);
      let otherUser = await userRepo.findOne({
        where: { email: 'test-milestone-routes-other@example.com' },
      });
      if (!otherUser) {
        otherUser = await userRepo.save(
          userRepo.create({
            email: 'test-milestone-routes-other@example.com',
            firstName: 'Other',
            lastName: 'User',
            idpUserId: 'test-idp-user-milestone-routes-other',
          })
        );
      }
      otherUserId = otherUser.id;

      tokenUsers[OWNER_TOKEN] = testUserId;
      tokenUsers[OTHER_TOKEN] = otherUserId;

      app = await buildApp();
    });

    afterAll(async () => {
      delete tokenUsers[OWNER_TOKEN];
      delete tokenUsers[OTHER_TOKEN];
      if (otherUserId) {
        await AppDataSource.getRepository(Project).delete({ ownerId: otherUserId });
        await AppDataSource.getRepository(User).delete({ id: otherUserId });
      }
    });

    describe('GET /api/projects/:projectId/timeline', () => {
      it('returns the milestone timeline for the project owner', async () => {
        await milestoneService.createMilestone({
          projectId: testProjectId,
          name: 'Foundation',
          targetDate: new Date('2024-03-01'),
          orderIndex: 1,
          status: MilestoneStatus.COMPLETED,
        });
        await milestoneService.createMilestone({
          projectId: testProjectId,
          name: 'Roof',
          targetDate: new Date('2024-06-01'),
          orderIndex: 2,
        });

        const response = await get(`/api/projects/${testProjectId}/timeline`);

        expect(response.status).toBe(200);
        // Exactly what the service returns, serialised as JSON
        const expected = JSON.parse(
          JSON.stringify(await milestoneService.getTimeline(testProjectId))
        );
        expect(response.body).toEqual(expected);
        expect(response.body.projectId).toBe(testProjectId);
        expect(response.body.progressPercentage).toBe(50);
        expect(response.body.milestones.map((m: { name: string }) => m.name)).toEqual([
          'Foundation',
          'Roof',
        ]);
      });

      it('returns a zeroed timeline for a project with no milestones', async () => {
        const response = await get(`/api/projects/${testProjectId}/timeline`);

        expect(response.status).toBe(200);
        expect(response.body.projectId).toBe(testProjectId);
        expect(response.body.milestones).toEqual([]);
        expect(response.body.progressPercentage).toBe(0);
        expect(Number.isNaN(Date.parse(response.body.startDate))).toBe(false);
        expect(Number.isNaN(Date.parse(response.body.endDate))).toBe(false);
      });

      it('returns 404 for a project owned by another user', async () => {
        const response = await get(`/api/projects/${testProjectId}/timeline`, OTHER_TOKEN);

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: 'Project not found' });
      });

      it('returns 404 for a missing project and for an invalid project id', async () => {
        const missing = await get(`/api/projects/${UNKNOWN_PROJECT_ID}/timeline`);
        const invalid = await get('/api/projects/not-a-uuid/timeline');

        expect(missing.status).toBe(404);
        expect(missing.body).toEqual({ error: 'Project not found' });
        expect(invalid.status).toBe(404);
        expect(invalid.body).toEqual({ error: 'Project not found' });
      });

      it('rejects an unauthenticated request with 401', async () => {
        const response = await request(app).get(`/api/projects/${testProjectId}/timeline`);

        expect(response.status).toBe(401);
      });
    });

    describe('GET /api/projects/:projectId/progress', () => {
      it('returns the milestone-count progress for the project owner', async () => {
        await milestoneService.createMilestone({
          projectId: testProjectId,
          name: 'Foundation',
          targetDate: new Date('2024-03-01'),
          orderIndex: 1,
          status: MilestoneStatus.COMPLETED,
        });
        await milestoneService.createMilestone({
          projectId: testProjectId,
          name: 'Roof',
          targetDate: new Date('2024-06-01'),
          orderIndex: 2,
        });

        const response = await get(`/api/projects/${testProjectId}/progress`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
          progressPercentage: await milestoneService.calculateProgress(testProjectId),
        });
        expect(response.body.progressPercentage).toBe(50);
      });

      it('returns zero progress for a project with no milestones', async () => {
        const response = await get(`/api/projects/${testProjectId}/progress`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ progressPercentage: 0 });
      });

      it('returns 404 for a project owned by another user', async () => {
        const response = await get(`/api/projects/${testProjectId}/progress`, OTHER_TOKEN);

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: 'Project not found' });
      });

      it('returns 404 for a missing project and for an invalid project id', async () => {
        const missing = await get(`/api/projects/${UNKNOWN_PROJECT_ID}/progress`);
        const invalid = await get('/api/projects/not-a-uuid/progress');

        expect(missing.status).toBe(404);
        expect(missing.body).toEqual({ error: 'Project not found' });
        expect(invalid.status).toBe(404);
        expect(invalid.body).toEqual({ error: 'Project not found' });
      });

      it('rejects an unauthenticated request with 401', async () => {
        const response = await request(app).get(`/api/projects/${testProjectId}/progress`);

        expect(response.status).toBe(401);
      });
    });

    describe('read-only handlers (X-7)', () => {
      it('does not change any stored milestone when both endpoints are read', async () => {
        await milestoneService.createMilestone({
          projectId: testProjectId,
          name: 'Foundation',
          targetDate: new Date('2024-03-01'),
          orderIndex: 1,
        });
        const milestoneRepo = AppDataSource.getRepository(Milestone);
        const before = await milestoneRepo.find({ where: { projectId: testProjectId } });

        await get(`/api/projects/${testProjectId}/timeline`);
        await get(`/api/projects/${testProjectId}/progress`);

        const after = await milestoneRepo.find({ where: { projectId: testProjectId } });
        expect(after).toEqual(before);
      });
    });

    describe('route collisions (mounted on /api/projects and /api/milestones)', () => {
      it('serves the new paths from the milestone router, not from /api/projects/:id', async () => {
        const timeline = await get(`/api/projects/${testProjectId}/timeline`);
        const progress = await get(`/api/projects/${testProjectId}/progress`);
        const project = await get(`/api/projects/${testProjectId}`);

        expect(timeline.body).toHaveProperty('milestones');
        expect(progress.body).toHaveProperty('progressPercentage');
        // The single-segment project route is untouched
        expect(project.status).toBe(200);
        expect(project.body.id).toBe(testProjectId);
      });

      it('leaves /api/milestones/:id behaviour unchanged', async () => {
        const milestone = await milestoneService.createMilestone({
          projectId: testProjectId,
          name: 'Collision check',
          targetDate: new Date('2024-03-01'),
          orderIndex: 1,
        });
        const auth = { Authorization: `Bearer ${OWNER_TOKEN}` };

        // There is still no GET /api/milestones/:id (and the new paths add none)
        const getById = await request(app).get(`/api/milestones/${milestone.id}`).set(auth);
        expect(getById.status).toBe(404);

        const updated = await request(app)
          .put(`/api/milestones/${milestone.id}`)
          .set(auth)
          .send({ name: 'Renamed' });
        expect(updated.status).toBe(200);
        expect(updated.body.name).toBe('Renamed');

        const completed = await request(app)
          .post(`/api/milestones/${milestone.id}/complete`)
          .set(auth);
        expect(completed.status).toBe(200);
        expect(completed.body.status).toBe(MilestoneStatus.COMPLETED);

        const removed = await request(app).delete(`/api/milestones/${milestone.id}`).set(auth);
        expect(removed.status).toBe(204);
      });

      it('keeps the other /api/projects/:projectId/* routes reachable', async () => {
        const tasks = await get(`/api/projects/${testProjectId}/tasks`);
        const budget = await get(`/api/projects/${testProjectId}/budget`);
        const milestones = await get(`/api/projects/${testProjectId}/milestones`);

        expect(tasks.status).toBe(200);
        expect(milestones.status).toBe(200);
        // No budget has been created for this project: the budget route answers, not the new ones
        expect(budget.status).toBe(404);
        expect(budget.body).not.toHaveProperty('progressPercentage');
      });
    });
  });
});
