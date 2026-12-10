import { Router } from "express";
import { collections } from "../db/mongo.js";
import {
  HttpError,
  asyncHandler,
  effectivePlan,
  publicUser,
  requireAuth,
  requireRole,
} from "../middleware/auth.js";
import { assertMenuStatus, escapeRegex, parsePagination, serializeMenuItem } from "../utils/validation.js";
import { monthlyOrderSeries } from "../utils/orders.js";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole("admin"));

const FREE_ACTIVE_LIMIT = 3;

adminRouter.get(
  "/stats",
  asyncHandler(async (req, res) => {
    const [
      totalUsers,
      totalVendors,
      totalCustomers,
      totalMenuItems,
      pendingMenuItems,
      totalTransactions,
      revenueAgg,
      blockedUsers,
      recentTransactions,
    ] = await Promise.all([
      collections.users.countDocuments({}),
      collections.users.countDocuments({ role: "vendor" }),
      collections.users.countDocuments({ role: "customer" }),
      collections.menuItems.countDocuments({}),
      collections.menuItems.countDocuments({ status: "pending" }),
      collections.transactions.countDocuments({}),
      collections.transactions
        .aggregate([
          { $match: { status: { $in: ["paid", "succeeded", "complete"] } } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ])
        .toArray(),
      collections.users.countDocuments({ isBlocked: true }),
      collections.transactions.find({}).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    const vendorIds = Array.from(
      new Set(recentTransactions.map((transaction) => String(transaction.vendorId))),
    );
    const vendors = await collections.users
      .find({ _id: { $in: vendorIds } })
      .project({ name: 1, businessName: 1, email: 1, image: 1 })
      .toArray();
    const vendorMap = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));

    res.json({
      stats: {
        totalUsers,
        totalVendors,
        totalCustomers,
        totalMenuItems,
        pendingMenuItems,
        totalTransactions,
        totalRevenue: revenueAgg[0]?.total ?? 0,
        blockedUsers,
      },
      orderSeries: await monthlyOrderSeries({}),
      recentTransactions: recentTransactions.map((transaction) => ({
        ...transaction,
        id: String(transaction._id),
        _id: undefined,
        vendor: vendorMap.get(String(transaction.vendorId)) ?? null,
      })),
    });
  }),
);

adminRouter.get(
  "/users",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const { search, role } = req.query;

    const filter = {};
    if (role && role !== "all") filter.role = String(role);
    if (search) {
      const pattern = new RegExp(escapeRegex(String(search).trim()), "i");
      filter.$or = [{ name: pattern }, { email: pattern }, { businessName: pattern }];
    }

    const [users, total] = await Promise.all([
      collections.users
        .find(filter)
        .project({
          name: 1,
          email: 1,
          image: 1,
          role: 1,
          isBlocked: 1,
          businessName: 1,
          subscriptionPlan: 1,
          subscriptionExpiresAt: 1,
          createdAt: 1,
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.users.countDocuments(filter),
    ]);

    res.json({
      users: users.map((user) => publicUser(user)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }),
);

adminRouter.patch(
  "/users/:id/block",
  asyncHandler(async (req, res) => {
    const target = await collections.users.findOne({ _id: req.params.id });
    if (!target) throw new HttpError(404, "User not found.");
    if (target.role === "admin") {
      throw new HttpError(403, "Administrator accounts cannot be blocked.");
    }
    if (String(target._id) === String(req.user._id)) {
      throw new HttpError(403, "You cannot block your own account.");
    }

    const isBlocked = Boolean(req.body?.isBlocked);
    await collections.users.updateOne(
      { _id: target._id },
      { $set: { isBlocked, updatedAt: new Date() } },
    );

    if (isBlocked) {
      await collections.sessions.deleteMany({ userId: String(target._id) });
    }

    res.json({
      message: isBlocked ? "User blocked successfully." : "User unblocked successfully.",
    });
  }),
);

adminRouter.get(
  "/menu",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const { search, status } = req.query;

    const filter = {};
    if (status && status !== "all") filter.status = String(status);
    if (search) {
      const pattern = new RegExp(escapeRegex(String(search).trim()), "i");
      filter.$or = [{ itemName: pattern }, { description: pattern }, { location: pattern }];
    }

    const [items, total] = await Promise.all([
      collections.menuItems
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.menuItems.countDocuments(filter),
    ]);

    const vendorIds = Array.from(new Set(items.map((item) => item.vendorId)));
    const vendors = await collections.users
      .find({ _id: { $in: vendorIds } })
      .project({ name: 1, businessName: 1, image: 1, email: 1, subscriptionPlan: 1, subscriptionExpiresAt: 1 })
      .toArray();
    const vendorMap = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));

    res.json({
      items: items.map((item) => {
        const vendor = vendorMap.get(String(item.vendorId)) ?? null;
        const serialized = serializeMenuItem(item, vendor);
        return {
          ...serialized,
          vendor: serialized.vendor
            ? { ...serialized.vendor, email: vendor?.email ?? null }
            : null,
        };
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }),
);

adminRouter.patch(
  "/menu/:id/status",
  asyncHandler(async (req, res) => {
    const status = assertMenuStatus(req.body?.status);
    const item = await collections.menuItems.findOne({ _id: req.params.id });
    if (!item) throw new HttpError(404, "Menu item not found.");

    if (status === "approved" && item.status !== "approved") {
      const vendor = await collections.users.findOne({ _id: item.vendorId });
      if (!vendor) throw new HttpError(404, "The vendor for this item no longer exists.");

      if (effectivePlan(vendor) !== "premium") {
        const activeCount = await collections.menuItems.countDocuments({
          vendorId: String(item.vendorId),
          status: "approved",
          isAvailable: { $ne: false },
          _id: { $ne: item._id },
        });
        if (activeCount >= FREE_ACTIVE_LIMIT) {
          throw new HttpError(
            409,
            "This vendor is on the Free plan and already has 3 active items. Ask them to upgrade to Premium before approving more.",
          );
        }
      }
    }

    await collections.menuItems.updateOne(
      { _id: item._id },
      { $set: { status, updatedAt: new Date() } },
    );
    const updated = await collections.menuItems.findOne({ _id: item._id });

    res.json({
      message: `Item status changed to ${status}.`,
      item: serializeMenuItem(updated, null),
    });
  }),
);

adminRouter.delete(
  "/menu/:id",
  asyncHandler(async (req, res) => {
    const result = await collections.menuItems.deleteOne({ _id: req.params.id });
    if (result.deletedCount === 0) throw new HttpError(404, "Menu item not found.");
    res.json({ message: "Menu item deleted." });
  }),
);

adminRouter.get(
  "/transactions",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};

    if (req.query.search) {
      filter.stripeSessionId = new RegExp(escapeRegex(String(req.query.search).trim()), "i");
    }
    if (req.query.status && req.query.status !== "all") {
      filter.status = String(req.query.status);
    }

    const [transactions, total] = await Promise.all([
      collections.transactions
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.transactions.countDocuments(filter),
    ]);

    const vendorIds = Array.from(
      new Set(transactions.map((transaction) => String(transaction.vendorId))),
    );
    const vendors = await collections.users
      .find({ _id: { $in: vendorIds } })
      .project({ name: 1, businessName: 1, email: 1, image: 1 })
      .toArray();
    const vendorMap = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));

    res.json({
      transactions: transactions.map((transaction) => ({
        id: String(transaction._id),
        vendorId: transaction.vendorId,
        vendor: vendorMap.get(String(transaction.vendorId)) ?? null,
        plan: transaction.plan,
        amount: transaction.amount,
        currency: transaction.currency,
        status: transaction.status,
        stripeSessionId: transaction.stripeSessionId,
        stripeSubscriptionId: transaction.stripeSubscriptionId ?? null,
        createdAt: transaction.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }),
);
