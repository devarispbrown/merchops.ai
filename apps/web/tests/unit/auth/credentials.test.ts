/**
 * Credentials Provider Tests
 *
 * Tests the email/password authentication flow including:
 * - Successful login
 * - Email normalization
 * - Password verification
 * - OAuth user rejection (no password)
 * - Invalid credentials handling
 * - Zod validation
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import { prismaMock, createTestUser } from '../../setup';

// We test the authorize logic directly by importing the provider
// and extracting its authorize function
vi.mock('next-auth/providers/credentials', () => ({
  default: vi.fn((config: any) => ({ ...config, type: 'credentials' })),
}));

vi.mock('next-auth/providers/google', () => ({
  default: vi.fn((config: any) => ({ ...config, type: 'oauth' })),
}));

vi.mock('resend', () => ({
  Resend: vi.fn(() => ({
    emails: { send: vi.fn() },
  })),
}));

// Import after mocks
import { credentialsProvider } from '@/server/auth/providers';

describe('Credentials Provider', () => {
  const authorize = (credentialsProvider as any).authorize;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('successful login', () => {
    it('should authenticate a valid user with correct password', async () => {
      const passwordHash = await bcrypt.hash('ValidPass1', 12);
      const user = createTestUser({ password_hash: passwordHash });

      prismaMock.user.findUnique.mockResolvedValue(user as any);

      const result = await authorize({
        email: 'test@example.com',
        password: 'ValidPass1',
      });

      expect(result).not.toBeNull();
      expect(result).toEqual({
        id: user.id,
        email: user.email,
        workspace_id: user.workspace_id,
      });
    });

    it('should normalize email to lowercase before lookup', async () => {
      const passwordHash = await bcrypt.hash('ValidPass1', 12);
      const user = createTestUser({ password_hash: passwordHash });

      prismaMock.user.findUnique.mockResolvedValue(user as any);

      await authorize({
        email: 'Test@Example.COM',
        password: 'ValidPass1',
      });

      expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'test@example.com' },
        select: {
          id: true,
          email: true,
          password_hash: true,
          workspace_id: true,
        },
      });
    });

    it('should reject email with whitespace (Zod validation)', async () => {
      // Zod email validator rejects emails with leading/trailing spaces
      const result = await authorize({
        email: '  test@example.com  ',
        password: 'ValidPass1',
      });

      expect(result).toBeNull();
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('failed login', () => {
    it('should return null for non-existent user', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      const result = await authorize({
        email: 'nobody@example.com',
        password: 'SomePass1',
      });

      expect(result).toBeNull();
    });

    it('should return null for incorrect password', async () => {
      const passwordHash = await bcrypt.hash('CorrectPass1', 12);
      const user = createTestUser({ password_hash: passwordHash });

      prismaMock.user.findUnique.mockResolvedValue(user as any);

      const result = await authorize({
        email: 'test@example.com',
        password: 'WrongPass1',
      });

      expect(result).toBeNull();
    });

    it('should return null for OAuth user without password', async () => {
      const user = createTestUser({ password_hash: null });

      prismaMock.user.findUnique.mockResolvedValue(user as any);

      const result = await authorize({
        email: 'test@example.com',
        password: 'AnyPass123',
      });

      expect(result).toBeNull();
    });
  });

  describe('input validation', () => {
    it('should return null for invalid email format', async () => {
      const result = await authorize({
        email: 'not-an-email',
        password: 'ValidPass1',
      });

      expect(result).toBeNull();
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });

    it('should return null for password shorter than 8 characters', async () => {
      const result = await authorize({
        email: 'test@example.com',
        password: 'Short1',
      });

      expect(result).toBeNull();
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });

    it('should return null for missing email', async () => {
      const result = await authorize({
        password: 'ValidPass1',
      });

      expect(result).toBeNull();
    });

    it('should return null for missing password', async () => {
      const result = await authorize({
        email: 'test@example.com',
      });

      expect(result).toBeNull();
    });
  });

  describe('workspace_id handling', () => {
    it('should return empty string for user without workspace', async () => {
      const passwordHash = await bcrypt.hash('ValidPass1', 12);
      const user = createTestUser({ password_hash: passwordHash, workspace_id: null });

      prismaMock.user.findUnique.mockResolvedValue(user as any);

      const result = await authorize({
        email: 'test@example.com',
        password: 'ValidPass1',
      });

      expect(result).not.toBeNull();
      expect(result!.workspace_id).toBe('');
    });
  });

  describe('error handling', () => {
    it('should return null on database error', async () => {
      prismaMock.user.findUnique.mockRejectedValue(new Error('DB connection failed'));

      const result = await authorize({
        email: 'test@example.com',
        password: 'ValidPass1',
      });

      expect(result).toBeNull();
    });
  });
});
