import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { bearer, jwt } from "better-auth/plugins";
import { createAuthMiddleware, APIError } from "better-auth/api";
import { env } from "../config/env.js";
import { db, mongoClient } from "../db/mongo.js";

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z]).{6,}$/;

const socialProviders = {};

if (env.googleClientId && env.googleClientSecret) {
  socialProviders.google = {
    clientId: env.googleClientId,
    clientSecret: env.googleClientSecret,
    prompt: "select_account",
  };
}

export const auth = betterAuth({
  appName: "PizzaHub",
  baseURL: env.authUrl,
  basePath: "/api/auth",
  secret: env.betterAuthSecret,
  trustedOrigins: Array.from(new Set([env.clientUrl, env.authUrl])),
  database: mongodbAdapter(db, { client: mongoClient, transaction: false }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
    autoSignIn: true,
  },

  socialProviders,

  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },

  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "customer",
        input: true,
      },
      isBlocked: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      businessName: {
        type: "string",
        required: false,
        input: true,
      },
      subscriptionPlan: {
        type: "string",
        required: false,
        defaultValue: "free",
        input: false,
      },
      subscriptionExpiresAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
    validateUserInfo: async ({ user }) => {
      if (user.isBlocked) {
        return {
          error: "account_blocked",
          errorDescription:
            "This account has been blocked by an administrator. Please contact support.",
        };
      }
      return;
    },
  },

  plugins: [
    bearer(),
    jwt({
      jwt: {
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
        expirationTime: "1h",
        definePayload: ({ user }) => ({
          name: user.name,
          email: user.email,
          role: user.role ?? "customer",
        }),
      },
    }),
  ],

  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          // Never allow admin (or any unknown role) to be created through
          // public registration. Admin accounts are assigned by the seed script.
          const safeRole = ["vendor", "customer"].includes(user.role)
            ? user.role
            : "customer";

          return {
            data: {
              ...user,
              role: safeRole,
              isBlocked: false,
              subscriptionPlan: "free",
            },
          };
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          // Blocked accounts must never be able to open a new session, no
          // matter which sign-in method they use.
          const user = await db.collection("user").findOne({ _id: session.userId });
          if (user?.isBlocked) {
            throw new APIError("FORBIDDEN", {
              message:
                "This account has been blocked by an administrator. Please contact support.",
            });
          }
          return { data: session };
        },
      },
    },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;

      const password = ctx.body?.password;
      if (typeof password !== "string" || !PASSWORD_RULE.test(password)) {
        throw new APIError("BAD_REQUEST", {
          message:
            "Password must be at least 6 characters long and include one uppercase and one lowercase letter.",
        });
      }
    }),
  },

  advanced: {
    database: {
      // Store Better Auth ids as plain UUID strings (the MongoDB adapter would
      // otherwise convert them to ObjectId), so business collections can join
      // on `_id` without any type conversion.
      generateId: () => crypto.randomUUID(),
    },
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: env.isProduction,
      path: "/",
    },
    useSecureCookies: env.isProduction,
  },

  rateLimit: {
    enabled: true,
    window: 60,
    max: 120,
  },
});

export async function getSessionUserByToken(sessionToken) {
  const headers = new Headers({
    authorization: `Bearer ${sessionToken}`,
  });
  const session = await auth.api.getSession({ headers });
  return session?.user ?? null;
}
