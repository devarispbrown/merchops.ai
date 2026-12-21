// NextAuth v5 Type Extensions
// Extend NextAuth types to include workspace information

import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      workspaceId: string;
    };
  }

  interface User {
    id?: string;
    email?: string | null;
    name?: string | null;
    image?: string | null;
    workspace_id?: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    email: string;
    workspaceId: string;
    jti?: string; // JWT ID for future revocation capability
  }
}
