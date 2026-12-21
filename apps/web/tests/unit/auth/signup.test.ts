/**
 * Signup API Route Tests
 *
 * Tests the POST /api/auth/signup endpoint including:
 * - Successful user creation
 * - Email normalization
 * - Password hashing
 * - Duplicate user rejection
 * - Input validation (email, password complexity)
 * - Workspace creation in transaction
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import { prismaMock } from '../../setup';

// Mock NextRequest / NextResponse
vi.mock('next/server', () => {
  class MockNextRequest {
    private body: any;
    constructor(url: string, init?: any) {
      this.body = init?.body;
    }
    async json() {
      return JSON.parse(this.body);
    }
  }

  return {
    NextRequest: MockNextRequest,
    NextResponse: {
      json: (body: any, init?: any) => ({
        body,
        status: init?.status ?? 200,
        async json() { return body; },
      }),
    },
  };
});

import { POST } from '@/app/api/auth/signup/route';

function makeRequest(body: any) {
  return {
    json: async () => body,
  } as any;
}

describe('Signup API Route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('successful signup', () => {
    it('should create user and workspace', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      prismaMock.$transaction.mockImplementation(async (fn: any) => {
        const workspace = { id: 'ws-123', name: "testuser's Workspace" };
        const user = {
          id: 'user-123',
          email: 'testuser@example.com',
          workspace_id: 'ws-123',
          created_at: new Date(),
        };
        // Simulate the transaction callback
        const tx = {
          workspace: { create: vi.fn().mockResolvedValue(workspace) },
          user: { create: vi.fn().mockResolvedValue(user) },
        };
        return fn(tx);
      });

      const response = await POST(makeRequest({
        email: 'TestUser@Example.com',
        password: 'ValidPass1',
      }));

      expect(response.status).toBe(201);
      const data = await response.json();
      expect(data.success).toBe(true);
      expect(data.user.email).toBe('testuser@example.com');
    });

    it('should normalize email to lowercase', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      let capturedEmail: string | null = null;
      prismaMock.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          workspace: { create: vi.fn().mockResolvedValue({ id: 'ws-1' }) },
          user: {
            create: vi.fn().mockImplementation(async (args: any) => {
              capturedEmail = args.data.email;
              return {
                id: 'u-1',
                email: args.data.email,
                workspace_id: 'ws-1',
                created_at: new Date(),
              };
            }),
          },
        };
        return fn(tx);
      });

      await POST(makeRequest({
        email: 'USER@EXAMPLE.COM',
        password: 'ValidPass1',
      }));

      // Verify the stored email was lowercased
      expect(capturedEmail).toBe('user@example.com');
    });

    it('should hash the password with bcrypt', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      let capturedPasswordHash: string | null = null;
      prismaMock.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          workspace: { create: vi.fn().mockResolvedValue({ id: 'ws-1' }) },
          user: {
            create: vi.fn().mockImplementation(async (args: any) => {
              capturedPasswordHash = args.data.password_hash;
              return {
                id: 'u-1',
                email: args.data.email,
                workspace_id: 'ws-1',
                created_at: new Date(),
              };
            }),
          },
        };
        return fn(tx);
      });

      await POST(makeRequest({
        email: 'user@example.com',
        password: 'ValidPass1',
      }));

      expect(capturedPasswordHash).not.toBeNull();
      // Verify the hash matches the original password
      const isValid = await bcrypt.compare('ValidPass1', capturedPasswordHash!);
      expect(isValid).toBe(true);
    });
  });

  describe('duplicate user rejection', () => {
    it('should return 409 if user already exists', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'existing-user',
        email: 'existing@example.com',
      } as any);

      const response = await POST(makeRequest({
        email: 'existing@example.com',
        password: 'ValidPass1',
      }));

      expect(response.status).toBe(409);
      const data = await response.json();
      expect(data.error).toContain('already exists');
    });
  });

  describe('validation errors', () => {
    it('should return 400 for invalid email', async () => {
      const response = await POST(makeRequest({
        email: 'not-an-email',
        password: 'ValidPass1',
      }));

      expect(response.status).toBe(400);
    });

    it('should return 400 for short password', async () => {
      const response = await POST(makeRequest({
        email: 'user@example.com',
        password: 'Short1',
      }));

      expect(response.status).toBe(400);
    });

    it('should return 400 for password without uppercase', async () => {
      const response = await POST(makeRequest({
        email: 'user@example.com',
        password: 'nouppercase1',
      }));

      expect(response.status).toBe(400);
    });

    it('should return 400 for password without lowercase', async () => {
      const response = await POST(makeRequest({
        email: 'user@example.com',
        password: 'NOLOWERCASE1',
      }));

      expect(response.status).toBe(400);
    });

    it('should return 400 for password without number', async () => {
      const response = await POST(makeRequest({
        email: 'user@example.com',
        password: 'NoNumberHere',
      }));

      expect(response.status).toBe(400);
    });

    it('should return 400 for missing email', async () => {
      const response = await POST(makeRequest({
        password: 'ValidPass1',
      }));

      expect(response.status).toBe(400);
    });

    it('should return 400 for missing password', async () => {
      const response = await POST(makeRequest({
        email: 'user@example.com',
      }));

      expect(response.status).toBe(400);
    });
  });

  describe('workspace creation', () => {
    it('should use email prefix as default workspace name', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      let capturedWorkspaceName: string | null = null;
      prismaMock.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          workspace: {
            create: vi.fn().mockImplementation(async (args: any) => {
              capturedWorkspaceName = args.data.name;
              return { id: 'ws-1', name: args.data.name };
            }),
          },
          user: {
            create: vi.fn().mockResolvedValue({
              id: 'u-1',
              email: 'myname@example.com',
              workspace_id: 'ws-1',
              created_at: new Date(),
            }),
          },
        };
        return fn(tx);
      });

      await POST(makeRequest({
        email: 'myname@example.com',
        password: 'ValidPass1',
      }));

      expect(capturedWorkspaceName).toBe("myname's Workspace");
    });

    it('should use provided workspace name when given', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      let capturedWorkspaceName: string | null = null;
      prismaMock.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          workspace: {
            create: vi.fn().mockImplementation(async (args: any) => {
              capturedWorkspaceName = args.data.name;
              return { id: 'ws-1', name: args.data.name };
            }),
          },
          user: {
            create: vi.fn().mockResolvedValue({
              id: 'u-1',
              email: 'user@example.com',
              workspace_id: 'ws-1',
              created_at: new Date(),
            }),
          },
        };
        return fn(tx);
      });

      await POST(makeRequest({
        email: 'user@example.com',
        password: 'ValidPass1',
        workspaceName: 'My Store',
      }));

      expect(capturedWorkspaceName).toBe('My Store');
    });
  });
});
