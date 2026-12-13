import express from "express";
import cors from "cors";
import multer from "multer";
import { toNodeHandler } from "better-auth/node";
import { env, allowedOrigins } from "./src/config/env.js";
import { connectDB } from "./src/db/mongo.js";
import { auth } from "./src/lib/auth.js";
import { HttpError } from "./src/middleware/auth.js";
import { meRouter } from "./src/routes/me.js";
import { menuRouter } from "./src/routes/menu.js";
import { vendorRouter } from "./src/routes/vendor.js";
import { ordersRouter } from "./src/routes/orders.js";
import { adminRouter } from "./src/routes/admin.js";
import { subscriptionRouter, stripeWebhookHandler } from "./src/routes/subscription.js";
import { uploadRouter } from "./src/routes/upload.js";

const app = express();
app.set("trust proxy", 1);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: ["set-auth-token"],
  }),
);

app.get("/", (req, res) => {
  res.json({ name: "PizzaHub API", status: "ok", version: "1.0.0" });
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

// Stripe needs the raw body to verify the webhook signature, so this route
// must be registered before express.json().
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  stripeWebhookHandler,
);

// Better Auth handles its own body parsing.
app.all("/api/auth/*splat", toNodeHandler(auth));
app.all("/api/auth", toNodeHandler(auth));

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api/me", meRouter);
app.use("/api/menu", menuRouter);
app.use("/api/vendor", vendorRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/admin", adminRouter);
app.use("/api/subscription", subscriptionRouter);
app.use("/api/upload", uploadRouter);

app.use((req, res) => {
  res.status(404).json({ message: "API route not found." });
});

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? "Image is too large. The maximum size is 5 MB."
        : "Image upload failed.";
    return res.status(400).json({ message });
  }

  if (error instanceof HttpError) {
    return res.status(error.status).json({
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
  }

  if (error?.status && error.status < 500) {
    return res.status(error.status).json({ message: error.message });
  }

  console.error("Unhandled API error:", error);
  return res.status(500).json({ message: "Something went wrong on the server." });
});

async function start() {
  try {
    await connectDB();
    app.listen(env.port, () => {
      console.log(`PizzaHub API listening on port ${env.port}`);
      if (env.googleClientId) {
        console.log(
          `Google OAuth redirect URI: ${env.authUrl}/api/auth/callback/google`,
        );
      }
    });
  } catch (error) {
    console.error("Failed to start PizzaHub API:", error);
    process.exit(1);
  }
}

start();

export default app;
