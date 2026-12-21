/**
 * Shopify Store Connection Route
 *
 * POST /api/shopify/connect
 *
 * Accepts a store domain, validates it, and returns the OAuth authorization URL.
 * The client then redirects the user to Shopify for authorization.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { getWorkspaceId } from '@/server/auth/session';
import { prisma } from '@/server/db/client';
import { logger } from '@/server/observability/logger';
import { generateAuthUrl, generateState, validateShop } from '@/server/shopify/oauth';

const connectSchema = z.object({
  storeDomain: z.string().min(1, 'Store domain is required'),
});

export async function POST(request: NextRequest) {
  try {
    // Require authentication
    let workspaceId: string;
    try {
      workspaceId = await getWorkspaceId();
    } catch {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const validated = connectSchema.parse(body);

    // Normalize: accept "my-store" or "my-store.myshopify.com"
    let shopDomain = validated.storeDomain.trim().toLowerCase();
    // Strip protocol if provided
    shopDomain = shopDomain.replace(/^https?:\/\//, '');
    // Strip trailing slash
    shopDomain = shopDomain.replace(/\/$/, '');
    // Add .myshopify.com if not present
    if (!shopDomain.endsWith('.myshopify.com')) {
      shopDomain = `${shopDomain}.myshopify.com`;
    }

    // Validate the final domain
    if (!validateShop(shopDomain)) {
      return NextResponse.json(
        { error: 'Invalid Shopify store domain. Use format: my-store or my-store.myshopify.com' },
        { status: 400 }
      );
    }

    // Check if workspace already has an active connection
    const existingConnection = await prisma.shopifyConnection.findFirst({
      where: {
        workspace_id: workspaceId,
        status: 'active',
      },
    });

    if (existingConnection) {
      return NextResponse.json(
        { error: 'Workspace already has an active Shopify connection. Disconnect first.' },
        { status: 409 }
      );
    }

    // Generate CSRF state and OAuth URL
    const state = generateState();
    const authUrl = generateAuthUrl(shopDomain, state);

    logger.info(
      { workspaceId, shop: shopDomain },
      'Shopify OAuth connection initiated'
    );

    // Return auth URL and set state cookie for CSRF verification in callback
    const response = NextResponse.json({ authUrl });

    response.cookies.set('shopify_oauth_state', state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 300,
      path: '/api/shopify',
    });

    response.cookies.set('shopify_oauth_shop', shopDomain, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 300,
      path: '/api/shopify',
    });

    response.cookies.set('shopify_oauth_workspace', workspaceId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 300,
      path: '/api/shopify',
    });

    return response;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid request', details: error.errors },
        { status: 400 }
      );
    }

    logger.error({ error }, 'Failed to initiate Shopify connection');
    return NextResponse.json(
      { error: 'Failed to initiate connection' },
      { status: 500 }
    );
  }
}

export const dynamic = 'force-dynamic';
