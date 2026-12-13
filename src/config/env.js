import "dotenv/config";

const rawPort = Number(process.env.PORT || 5000);

const trimSlash = (value) => value.replace(/\/+$/, "");

const required = (key, value) => {
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
};

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction: process.env.NODE_ENV === "production",
  port: rawPort,

  // Public origin of the web app. Better Auth builds OAuth callbacks from this
  // value, and Next.js proxies /api/* to this Express server.
  clientUrl: trimSlash(process.env.CLIENT_URL || process.env.CLIENT_ORIGIN || "http://localhost:3000"),
  authUrl: trimSlash(
    process.env.BETTER_AUTH_URL ||
      process.env.CLIENT_URL ||
      process.env.CLIENT_ORIGIN ||
      "http://localhost:3000",
  ),

  betterAuthSecret: required("BETTER_AUTH_SECRET", process.env.BETTER_AUTH_SECRET),

  mongodbUri: required("MONGODB_URI", process.env.MONGODB_URI),
  mongodbDb: process.env.MONGODB_DB || "pizzahub",

  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",

  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  stripePremiumPriceId: process.env.STRIPE_PREMIUM_PRICE_ID || "",
  premiumCurrency: process.env.PREMIUM_CURRENCY || "usd",
  premiumAmount: Number(process.env.PREMIUM_AMOUNT || 999),

  imgbbApiKey: process.env.IMGBB_API_KEY || "",

  jwtIssuer: process.env.JWT_ISSUER || "pizzahub",
  jwtAudience: process.env.JWT_AUDIENCE || "pizzahub-api",

  // Used internally to fetch the public JWKS from Better Auth.
  internalUrl: trimSlash(process.env.INTERNAL_API_URL || `http://127.0.0.1:${rawPort}`),

  adminName: process.env.ADMIN_NAME || "PizzaHub Admin",
  adminEmail: process.env.ADMIN_EMAIL || "",
  adminPassword: process.env.ADMIN_PASSWORD || "",
};

export const allowedOrigins = Array.from(new Set([env.clientUrl, env.authUrl]));

// A localhost auth URL in production makes Better Auth send Google a
// redirect_uri that can never be reached from a deployed client.
if (env.isProduction && /localhost|127\.0\.0\.1/.test(env.authUrl)) {
  console.warn(
    "WARNING: BETTER_AUTH_URL points to localhost in production. " +
      "Set it to the public client origin, e.g. https://your-client.vercel.app",
  );
}
