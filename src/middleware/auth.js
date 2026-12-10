import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { collections } from "../db/mongo.js";

const jwks = createRemoteJWKSet(new URL("/api/auth/jwks", env.internalUrl), {
  cacheMaxAge: 10 * 60 * 1000,
  cooldownDuration: 30 * 1000,
});

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function effectivePlan(user) {
  if (!user) return "free";
  if (user.subscriptionPlan !== "premium") return "free";
  if (!user.subscriptionExpiresAt) return "premium";
  const expires = new Date(user.subscriptionExpiresAt);
  if (Number.isNaN(expires.getTime())) return "free";
  return expires.getTime() > Date.now() ? "premium" : "free";
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: String(user._id ?? user.id),
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    role: user.role ?? "customer",
    isBlocked: Boolean(user.isBlocked),
    businessName: user.businessName ?? null,
    subscriptionPlan: effectivePlan(user),
    subscriptionExpiresAt: user.subscriptionExpiresAt ?? null,
    createdAt: user.createdAt ?? null,
  };
}

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
      throw new HttpError(401, "Authentication required. Please sign in.");
    }

    const token = header.slice(7).trim();
    if (!token) {
      throw new HttpError(401, "Authentication required. Please sign in.");
    }

    let payload;
    try {
      const result = await jwtVerify(token, jwks, {
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
      });
      payload = result.payload;
    } catch {
      throw new HttpError(401, "Your session has expired. Please sign in again.");
    }

    if (!payload.sub) {
      throw new HttpError(401, "Invalid authentication token.");
    }

    const user = await collections.users.findOne({ _id: payload.sub });
    if (!user) {
      throw new HttpError(401, "Your account could not be found.");
    }

    if (user.isBlocked) {
      throw new HttpError(
        403,
        "Your account has been blocked. Please contact the administrator.",
      );
    }

    req.user = user;
    req.jwt = payload;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new HttpError(401, "Authentication required."));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new HttpError(403, "You do not have permission to perform this action."),
      );
    }
    next();
  };
}

export function requireVendor(req, res, next) {
  return requireRole("vendor")(req, res, next);
}

export function requireCustomer(req, res, next) {
  return requireRole("customer")(req, res, next);
}

export function requireAdmin(req, res, next) {
  return requireRole("admin")(req, res, next);
}
