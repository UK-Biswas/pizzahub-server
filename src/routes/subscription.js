import { Router } from "express";
import Stripe from "stripe";
import { env } from "../config/env.js";
import { collections } from "../db/mongo.js";
import {
  HttpError,
  asyncHandler,
  effectivePlan,
  requireAuth,
  requireRole,
} from "../middleware/auth.js";
import { newId } from "../utils/validation.js";

export const subscriptionRouter = Router();

export const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;

const PREMIUM_DURATION_DAYS = 30;

// Newer Stripe API versions expose the billing period on the subscription
// item instead of the subscription object itself. Support both.
function subscriptionExpiry(subscription) {
  const seconds =
    subscription?.items?.data?.[0]?.current_period_end ??
    subscription?.current_period_end;

  return seconds
    ? new Date(seconds * 1000)
    : new Date(Date.now() + PREMIUM_DURATION_DAYS * 24 * 60 * 60 * 1000);
}

async function applyPremium(vendorId, expiresAt, stripeSubscriptionId) {
  const update = {
    subscriptionPlan: "premium",
    subscriptionExpiresAt: expiresAt,
    updatedAt: new Date(),
  };
  if (stripeSubscriptionId) update.stripeSubscriptionId = stripeSubscriptionId;

  const result = await collections.users.updateOne({ _id: vendorId }, { $set: update });
  return result.modifiedCount > 0;
}

subscriptionRouter.get(
  "/status",
  requireAuth,
  requireRole("vendor"),
  asyncHandler(async (req, res) => {
    const latest = await collections.transactions
      .find({ vendorId: String(req.user._id) })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray();

    res.json({
      plan: effectivePlan(req.user),
      expiresAt: req.user.subscriptionExpiresAt ?? null,
      transactions: latest.map((transaction) => ({
        id: String(transaction._id),
        plan: transaction.plan,
        amount: transaction.amount,
        currency: transaction.currency,
        status: transaction.status,
        createdAt: transaction.createdAt,
        stripeSessionId: transaction.stripeSessionId,
      })),
    });
  }),
);

subscriptionRouter.post(
  "/checkout",
  requireAuth,
  requireRole("vendor"),
  asyncHandler(async (req, res) => {
    if (!stripe) {
      throw new HttpError(
        503,
        "Stripe is not configured yet. Add STRIPE_SECRET_KEY on the server.",
      );
    }
    if (!env.stripePremiumPriceId) {
      throw new HttpError(
        503,
        "Stripe is not configured yet. Add STRIPE_PREMIUM_PRICE_ID on the server.",
      );
    }

    const vendorId = String(req.user._id);

    // A vendor can only ever buy a subscription for their own account.
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: env.stripePremiumPriceId, quantity: 1 }],
      client_reference_id: vendorId,
      customer_email: req.user.email,
      metadata: { vendorId, plan: "premium" },
      subscription_data: {
        metadata: { vendorId, plan: "premium" },
      },
      success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.clientUrl}/payment/cancel`,
      allow_promotion_codes: true,
    });

    await collections.transactions.updateOne(
      { stripeSessionId: session.id },
      {
        $setOnInsert: {
          _id: newId(),
          vendorId,
          plan: "premium",
          amount: env.premiumAmount / 100,
          currency: env.premiumCurrency,
          stripeSessionId: session.id,
          stripeSubscriptionId: null,
          status: "pending",
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );

    res.json({ url: session.url, sessionId: session.id });
  }),
);

subscriptionRouter.get(
  "/checkout/:sessionId",
  requireAuth,
  requireRole("vendor"),
  asyncHandler(async (req, res) => {
    const vendorId = String(req.user._id);
    let transaction = await collections.transactions.findOne({
      stripeSessionId: req.params.sessionId,
      vendorId,
    });

    if (!transaction) {
      throw new HttpError(404, "Payment session not found.");
    }

    // Once a webhook secret is configured, Stripe webhooks are the only source
    // of truth for activating Premium (see the checklist in the assignment).
    // Without a webhook secret (local development), verify the session directly
    // with Stripe so the success page still works and never trust the redirect.
    const canVerifyDirectly = Boolean(stripe) && !env.stripeWebhookSecret;
    if (transaction.status !== "paid" && canVerifyDirectly) {
      try {
        const session = await stripe.checkout.sessions.retrieve(req.params.sessionId);
        const paid =
          session.payment_status === "paid" ||
          (session.mode === "subscription" && session.status === "complete");

        if (paid) {
          const subscriptionId =
            typeof session.subscription === "string"
              ? session.subscription
              : (session.subscription?.id ?? null);

          let expiresAt = subscriptionExpiry();

          if (subscriptionId) {
            const subscription = await stripe.subscriptions.retrieve(subscriptionId);
            expiresAt = subscriptionExpiry(subscription);
          }

          await collections.transactions.updateOne(
            { stripeSessionId: session.id },
            {
              $set: {
                status: "paid",
                amount: (session.amount_total ?? env.premiumAmount) / 100,
                currency: session.currency ?? env.premiumCurrency,
                stripeSubscriptionId: subscriptionId,
                paidAt: new Date(),
              },
            },
          );

          await applyPremium(vendorId, expiresAt, subscriptionId);

          transaction = await collections.transactions.findOne({
            stripeSessionId: req.params.sessionId,
          });
        }
      } catch (error) {
        // A temporary Stripe or network failure should not break the polling
        // page; the webhook can still activate the plan later.
        console.error("Stripe session verification failed:", error.message);
      }
    }

    const user = await collections.users.findOne({ _id: vendorId });

    res.json({
      sessionId: transaction.stripeSessionId,
      status: transaction.status,
      amount: transaction.amount,
      currency: transaction.currency,
      plan: effectivePlan(user),
      expiresAt: user?.subscriptionExpiresAt ?? null,
      paidAt:
        transaction.paidAt ??
        (transaction.status === "paid" ? transaction.createdAt : null),
    });
  }),
);

async function vendorIdFromSubscription(subscription) {
  if (!subscription) return null;
  if (subscription.metadata?.vendorId) return subscription.metadata.vendorId;
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer?.id;
  if (!customerId) return null;
  const user = await collections.users.findOne({ stripeCustomerId: customerId });
  return user ? String(user._id) : null;
}

export async function stripeWebhookHandler(req, res) {
  if (!stripe || !env.stripeWebhookSecret) {
    return res.status(503).json({ error: "Stripe webhook is not configured." });
  }

  const signature = req.headers["stripe-signature"];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, signature, env.stripeWebhookSecret);
  } catch (error) {
    return res.status(400).json({ error: `Invalid Stripe signature: ${error.message}` });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        if (session.mode !== "subscription") break;

        const vendorId = session.metadata?.vendorId || session.client_reference_id;
        if (!vendorId) break;

        const subscriptionId =
          typeof session.subscription === "string"
            ? session.subscription
            : session.subscription?.id;

        let expiresAt = subscriptionExpiry();
        let stripeSubscriptionId = subscriptionId ?? null;

        if (subscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          expiresAt = subscriptionExpiry(subscription);
          stripeSubscriptionId = subscription.id;
        }

        if (session.payment_status === "paid" || session.status === "complete") {
          await collections.transactions.updateOne(
            { stripeSessionId: session.id },
            {
              $set: {
                vendorId,
                plan: "premium",
                amount: (session.amount_total ?? env.premiumAmount) / 100,
                currency: session.currency ?? env.premiumCurrency,
                stripeSubscriptionId,
                status: "paid",
                paidAt: new Date(),
              },
              $setOnInsert: {
                _id: newId(),
                stripeSessionId: session.id,
                createdAt: new Date(),
              },
            },
            { upsert: true },
          );

          await applyPremium(vendorId, expiresAt, stripeSubscriptionId);
        }
        break;
      }

      case "invoice.payment_succeeded": {
        const invoice = event.data.object;
        const subscriptionId =
          typeof invoice.subscription === "string"
            ? invoice.subscription
            : invoice.subscription?.id;
        if (!subscriptionId) break;

        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const vendorId = await vendorIdFromSubscription(subscription);
        if (!vendorId) break;

        const expiresAt = subscriptionExpiry(subscription);

        await collections.transactions.updateOne(
          { stripeSessionId: invoice.id },
          {
            $set: {
              vendorId,
              plan: "premium",
              amount: (invoice.amount_paid ?? 0) / 100,
              currency: invoice.currency ?? env.premiumCurrency,
              stripeSubscriptionId: subscription.id,
              status: "paid",
              paidAt: new Date(),
            },
            $setOnInsert: {
              _id: newId(),
              stripeSessionId: invoice.id,
              createdAt: new Date(),
            },
          },
          { upsert: true },
        );

        if (["active", "trialing"].includes(subscription.status)) {
          await applyPremium(vendorId, expiresAt, subscription.id);
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.created": {
        const subscription = event.data.object;
        const vendorId = await vendorIdFromSubscription(subscription);
        if (!vendorId) break;

        if (["active", "trialing"].includes(subscription.status)) {
          const expiresAt = subscriptionExpiry(subscription);
          await applyPremium(vendorId, expiresAt, subscription.id);
        } else if (["canceled", "unpaid", "incomplete_expired"].includes(subscription.status)) {
          await collections.users.updateOne(
            { _id: vendorId },
            { $set: { subscriptionPlan: "free", subscriptionExpiresAt: null, updatedAt: new Date() } },
          );
        }
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object;
        const vendorId = await vendorIdFromSubscription(subscription);
        if (!vendorId) break;

        await collections.users.updateOne(
          { _id: vendorId },
          { $set: { subscriptionPlan: "free", subscriptionExpiresAt: null, updatedAt: new Date() } },
        );
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object;
        const subscriptionId =
          typeof invoice.subscription === "string"
            ? invoice.subscription
            : invoice.subscription?.id;
        if (!subscriptionId) break;

        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const vendorId = await vendorIdFromSubscription(subscription);
        if (!vendorId) break;

        await collections.transactions.updateOne(
          { stripeSessionId: invoice.id },
          {
            $set: {
              vendorId,
              plan: "premium",
              amount: (invoice.amount_due ?? 0) / 100,
              currency: invoice.currency ?? env.premiumCurrency,
              stripeSubscriptionId: subscription.id,
              status: "failed",
            },
            $setOnInsert: {
              _id: newId(),
              stripeSessionId: invoice.id,
              createdAt: new Date(),
            },
          },
          { upsert: true },
        );
        break;
      }

      default:
        break;
    }

    res.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook handling failed:", error);
    res.status(500).json({ error: "Webhook handler failed." });
  }
}
