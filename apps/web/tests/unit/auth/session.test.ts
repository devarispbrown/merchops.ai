/**
 * Session Utilities Tests
 *
 * Tests server-side session helpers including:
 * - Session retrieval
 * - Auth requirement enforcement
 * - Workspace access verification
 * - Cross-tenant isolation
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prismaMock, createTestUser } from '../../setup';

// Mock the auth function
const mockAuth = vi.fn();
vi.mock('@/server/auth', () => ({
  auth: () => mockAuth(),
}));

// Mock next/navigation
const mockRedirect = vi.fn();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error(`REDIRECT:${url}`);
  },
}));

import {
  getServerSession,
  requireAuth,
  getCurrentUser,
  getCurrentWorkspace,
  getWorkspaceId,
  verifyWorkspaceAccess,
} from '@/server/auth/session';

describe('Session Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockReset();
    mockRedirect.mockReset();
  });

  describe('getServerSession', () => {
    it('should return session when authenticated', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      const result = await getServerSession();
      expect(result).toEqual(session);
    });

    it('should return null when not authenticated', async () => {
      mockAuth.mockResolvedValue(null);

      const result = await getServerSession();
      expect(result).toBeNull();
    });
  });

  describe('requireAuth', () => {
    it('should return session when authenticated', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      const result = await requireAuth();
      expect(result).toEqual(session);
    });

    it('should redirect to /login when not authenticated', async () => {
      mockAuth.mockResolvedValue(null);

      await expect(requireAuth()).rejects.toThrow('REDIRECT:/login');
      expect(mockRedirect).toHaveBeenCalledWith('/login');
    });

    it('should redirect when session exists but user is missing', async () => {
      mockAuth.mockResolvedValue({ user: null });

      await expect(requireAuth()).rejects.toThrow('REDIRECT:/login');
    });
  });

  describe('getCurrentUser', () => {
    it('should fetch user from database when authenticated', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      const dbUser = createTestUser({ id: 'user-1' });
      prismaMock.user.findUnique.mockResolvedValue(dbUser as any);

      const result = await getCurrentUser();
      expect(result).toEqual(dbUser);
      expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { id: true, email: true, workspace_id: true, created_at: true },
      });
    });

    it('should return null when not authenticated', async () => {
      mockAuth.mockResolvedValue(null);

      const result = await getCurrentUser();
      expect(result).toBeNull();
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('getCurrentWorkspace', () => {
    it('should fetch workspace with active shopify connections', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      const workspace = {
        id: 'ws-1',
        name: 'Test Workspace',
        shopify_connections: [],
      };
      prismaMock.workspace.findUnique.mockResolvedValue(workspace as any);

      const result = await getCurrentWorkspace();
      expect(result).toEqual(workspace);
    });

    it('should return null when workspaceId is empty', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: '' },
      };
      mockAuth.mockResolvedValue(session);

      const result = await getCurrentWorkspace();
      expect(result).toBeNull();
    });

    it('should return null when not authenticated', async () => {
      mockAuth.mockResolvedValue(null);

      const result = await getCurrentWorkspace();
      expect(result).toBeNull();
    });
  });

  describe('getWorkspaceId', () => {
    it('should return workspace ID when authenticated', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      const result = await getWorkspaceId();
      expect(result).toBe('ws-1');
    });

    it('should throw when not authenticated', async () => {
      mockAuth.mockResolvedValue(null);

      await expect(getWorkspaceId()).rejects.toThrow('No workspace found');
    });

    it('should throw when workspace ID is empty', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: '' },
      };
      mockAuth.mockResolvedValue(session);

      await expect(getWorkspaceId()).rejects.toThrow('No workspace found');
    });
  });

  describe('verifyWorkspaceAccess', () => {
    it('should return true when resource belongs to user workspace', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      const result = await verifyWorkspaceAccess('ws-1');
      expect(result).toBe(true);
    });

    it('should throw when resource belongs to different workspace', async () => {
      const session = {
        user: { id: 'user-1', email: 'test@example.com', workspaceId: 'ws-1' },
      };
      mockAuth.mockResolvedValue(session);

      await expect(verifyWorkspaceAccess('ws-2')).rejects.toThrow('Access denied');
    });

    it('should throw when not authenticated', async () => {
      mockAuth.mockResolvedValue(null);

      await expect(verifyWorkspaceAccess('ws-1')).rejects.toThrow('Not authenticated');
    });
  });
});
