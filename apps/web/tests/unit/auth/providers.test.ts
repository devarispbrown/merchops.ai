/**
 * Auth Providers Tests
 *
 * Tests provider configuration and dynamic loading including:
 * - Credentials provider always enabled
 * - Conditional enabling of OAuth and email providers
 * - Provider structure validation
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock external dependencies
vi.mock('next-auth/providers/credentials', () => ({
  default: vi.fn((config: any) => ({ ...config, type: 'credentials', id: 'credentials' })),
}));

vi.mock('next-auth/providers/google', () => ({
  default: vi.fn((config: any) => ({ ...config, type: 'oauth', id: 'google' })),
}));

vi.mock('resend', () => ({
  Resend: vi.fn(() => ({
    emails: { send: vi.fn() },
  })),
}));

describe('Auth Providers', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    // Clear all provider-related env vars
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_PROVIDER_API_KEY;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.SHOPIFY_AUTH_CLIENT_ID;
    delete process.env.SHOPIFY_AUTH_CLIENT_SECRET;
    delete process.env.SHOPIFY_CLIENT_ID;
    delete process.env.SHOPIFY_CLIENT_SECRET;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('should always include credentials provider', async () => {
    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasCredentials = providers.some(
      (p: any) => p.id === 'credentials'
    );
    expect(hasCredentials).toBe(true);
  });

  it('should include email provider when RESEND_API_KEY is set', async () => {
    process.env.RESEND_API_KEY = 'test-resend-key';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasEmail = providers.some((p: any) => p.id === 'email');
    expect(hasEmail).toBe(true);
  });

  it('should include email provider when EMAIL_PROVIDER_API_KEY is set', async () => {
    process.env.EMAIL_PROVIDER_API_KEY = 'test-email-key';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasEmail = providers.some((p: any) => p.id === 'email');
    expect(hasEmail).toBe(true);
  });

  it('should not include email provider when no API key is set', async () => {
    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasEmail = providers.some((p: any) => p.id === 'email');
    expect(hasEmail).toBe(false);
  });

  it('should include Google provider when both client ID and secret are set', async () => {
    process.env.GOOGLE_CLIENT_ID = 'test-google-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-secret';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasGoogle = providers.some((p: any) => p.id === 'google');
    expect(hasGoogle).toBe(true);
  });

  it('should not include Google provider when client ID is missing', async () => {
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-secret';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasGoogle = providers.some((p: any) => p.id === 'google');
    expect(hasGoogle).toBe(false);
  });

  it('should include Shopify provider when auth credentials are set', async () => {
    process.env.SHOPIFY_AUTH_CLIENT_ID = 'test-shopify-id';
    process.env.SHOPIFY_AUTH_CLIENT_SECRET = 'test-shopify-secret';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasShopify = providers.some((p: any) => p.id === 'shopify');
    expect(hasShopify).toBe(true);
  });

  it('should fall back to store Shopify credentials for auth', async () => {
    process.env.SHOPIFY_CLIENT_ID = 'test-store-id';
    process.env.SHOPIFY_CLIENT_SECRET = 'test-store-secret';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasShopify = providers.some((p: any) => p.id === 'shopify');
    expect(hasShopify).toBe(true);
  });

  it('should not include Shopify provider when no credentials are set', async () => {
    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    const hasShopify = providers.some((p: any) => p.id === 'shopify');
    expect(hasShopify).toBe(false);
  });

  it('should only have credentials when no optional env vars are set', async () => {
    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    expect(providers).toHaveLength(1);
    expect(providers[0].id).toBe('credentials');
  });

  it('should include all providers when all env vars are set', async () => {
    process.env.RESEND_API_KEY = 'test-resend-key';
    process.env.GOOGLE_CLIENT_ID = 'test-google-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-secret';
    process.env.SHOPIFY_AUTH_CLIENT_ID = 'test-shopify-id';
    process.env.SHOPIFY_AUTH_CLIENT_SECRET = 'test-shopify-secret';

    const { getEnabledProviders } = await import('@/server/auth/providers');
    const providers = getEnabledProviders();

    expect(providers).toHaveLength(4);
    const ids = providers.map((p: any) => p.id);
    expect(ids).toContain('credentials');
    expect(ids).toContain('email');
    expect(ids).toContain('google');
    expect(ids).toContain('shopify');
  });
});

describe('Shopify Provider Configuration', () => {
  it('should have correct OAuth URLs', async () => {
    vi.resetModules();

    vi.mock('next-auth/providers/credentials', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'credentials', id: 'credentials' })),
    }));
    vi.mock('next-auth/providers/google', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'oauth', id: 'google' })),
    }));
    vi.mock('resend', () => ({
      Resend: vi.fn(() => ({
        emails: { send: vi.fn() },
      })),
    }));

    const { shopifyProvider } = await import('@/server/auth/providers');

    expect(shopifyProvider.authorization.url).toBe(
      'https://accounts.shopify.com/oauth/authorize'
    );
    expect(shopifyProvider.token).toBe(
      'https://accounts.shopify.com/oauth/token'
    );
    expect(shopifyProvider.userinfo).toBe(
      'https://accounts.shopify.com/oauth/userinfo'
    );
  });

  it('should map profile correctly', async () => {
    vi.resetModules();

    vi.mock('next-auth/providers/credentials', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'credentials', id: 'credentials' })),
    }));
    vi.mock('next-auth/providers/google', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'oauth', id: 'google' })),
    }));
    vi.mock('resend', () => ({
      Resend: vi.fn(() => ({
        emails: { send: vi.fn() },
      })),
    }));

    const { shopifyProvider } = await import('@/server/auth/providers');

    const profile = {
      sub: 'shopify-user-123',
      name: 'Test Merchant',
      email: 'merchant@shop.com',
      picture: 'https://example.com/avatar.jpg',
    };

    const mapped = shopifyProvider.profile(profile);

    expect(mapped).toEqual({
      id: 'shopify-user-123',
      name: 'Test Merchant',
      email: 'merchant@shop.com',
      image: 'https://example.com/avatar.jpg',
    });
  });

  it('should have correct scopes', async () => {
    vi.resetModules();

    vi.mock('next-auth/providers/credentials', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'credentials', id: 'credentials' })),
    }));
    vi.mock('next-auth/providers/google', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'oauth', id: 'google' })),
    }));
    vi.mock('resend', () => ({
      Resend: vi.fn(() => ({
        emails: { send: vi.fn() },
      })),
    }));

    const { shopifyProvider } = await import('@/server/auth/providers');

    expect(shopifyProvider.authorization.params.scope).toBe('openid email profile');
  });
});

describe('Email Provider Configuration', () => {
  it('should have correct token expiry (24 hours)', async () => {
    vi.resetModules();

    vi.mock('next-auth/providers/credentials', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'credentials', id: 'credentials' })),
    }));
    vi.mock('next-auth/providers/google', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'oauth', id: 'google' })),
    }));
    vi.mock('resend', () => ({
      Resend: vi.fn(() => ({
        emails: { send: vi.fn() },
      })),
    }));

    const { emailProvider } = await import('@/server/auth/providers');

    expect(emailProvider.maxAge).toBe(24 * 60 * 60);
  });

  it('should throw when API key is missing', async () => {
    vi.resetModules();
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_PROVIDER_API_KEY;

    vi.mock('next-auth/providers/credentials', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'credentials', id: 'credentials' })),
    }));
    vi.mock('next-auth/providers/google', () => ({
      default: vi.fn((config: any) => ({ ...config, type: 'oauth', id: 'google' })),
    }));
    vi.mock('resend', () => ({
      Resend: vi.fn(() => ({
        emails: { send: vi.fn() },
      })),
    }));

    const { emailProvider } = await import('@/server/auth/providers');

    await expect(
      emailProvider.sendVerificationRequest({
        identifier: 'test@example.com',
        url: 'https://example.com/verify',
        provider: { from: 'noreply@example.com' },
      })
    ).rejects.toThrow('Email service not configured');
  });
});
