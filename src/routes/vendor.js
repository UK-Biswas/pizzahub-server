import { Router } from "express";
import { collections } from "../db/mongo.js";
import {
  HttpError,
  asyncHandler,
  effectivePlan,
  requireAuth,
  requireRole,
} from "../middleware/auth.js";
import {
  CATEGORIES,
  assertCategory,
  cleanString,
  isValidHttpUrl,
  newId,
  optionalString,
  parsePrice,
  serializeMenuItem,
} from "../utils/validation.js";
import { hydrateOrders, monthlyOrderSeries } from "../utils/orders.js";

export const vendorRouter = Router();

vendorRouter.use(requireAuth, requireRole("vendor"));

const FREE_ACTIVE_LIMIT = 3;

async function countActiveItems(vendorId) {
  return collections.menuItems.countDocuments({
    vendorId,
    status: { $in: ["pending", "approved"] },
    isAvailable: { $ne: false },
  });
}

function validateImages(images, { required = true } = {}) {
  if (images === undefined) {
    if (required) throw new HttpError(400, "At least one item image is required.");
    return undefined;
  }
  if (!Array.isArray(images) || images.length === 0) {
    throw new HttpError(400, "At least one item image is required.");
  }
  if (images.length > 5) {
    throw new HttpError(400, "A menu item can have at most 5 images.");
  }
  const cleaned = images.map((image) => cleanString(image, { field: "Image URL", max: 500 }));
  if (cleaned.some((image) => !isValidHttpUrl(image))) {
    throw new HttpError(400, "Every image must be a valid URL.");
  }
  return cleaned;
}

vendorRouter.get(
  "/stats",
  asyncHandler(async (req, res) => {
    const vendorId = String(req.user._id);

    const [totalMenuItems, activeMenuItems, pendingOrders, acceptedOrders, totalOrders, recent] =
      await Promise.all([
        collections.menuItems.countDocuments({ vendorId }),
        collections.menuItems.countDocuments({
          vendorId,
          status: "approved",
          isAvailable: { $ne: false },
        }),
        collections.orders.countDocuments({ vendorId, status: "pending" }),
        collections.orders.countDocuments({ vendorId, status: "accepted" }),
        collections.orders.countDocuments({ vendorId }),
        collections.orders.find({ vendorId }).sort({ createdAt: -1 }).limit(5).toArray(),
      ]);

    const plan = effectivePlan(req.user);
    const orderSeries = await monthlyOrderSeries({ vendorId });

    res.json({
      stats: {
        totalMenuItems,
        activeMenuItems,
        pendingMenuItems: await collections.menuItems.countDocuments({
          vendorId,
          status: "pending",
        }),
        pendingOrders,
        acceptedOrders,
        totalOrders,
        subscriptionPlan: plan,
        subscriptionExpiresAt: req.user.subscriptionExpiresAt ?? null,
        activeLimit: plan === "premium" ? null : FREE_ACTIVE_LIMIT,
        activeItemsUsed: await countActiveItems(vendorId),
      },
      orderSeries,
      recentOrders: await hydrateOrders(recent),
    });
  }),
);

vendorRouter.get(
  "/menu",
  asyncHandler(async (req, res) => {
    const items = await collections.menuItems
      .find({ vendorId: String(req.user._id) })
      .sort({ createdAt: -1 })
      .toArray();

    res.json({ items: items.map((item) => serializeMenuItem(item, req.user)) });
  }),
);

vendorRouter.get(
  "/menu/:id",
  asyncHandler(async (req, res) => {
    const item = await collections.menuItems.findOne({
      _id: req.params.id,
      vendorId: String(req.user._id),
    });
    if (!item) throw new HttpError(404, "Menu item not found.");
    res.json({ item: serializeMenuItem(item, req.user) });
  }),
);

vendorRouter.post(
  "/menu",
  asyncHandler(async (req, res) => {
    const vendorId = String(req.user._id);
    const plan = effectivePlan(req.user);
    const activeItems = await countActiveItems(vendorId);

    if (plan !== "premium" && activeItems >= FREE_ACTIVE_LIMIT) {
      throw new HttpError(
        403,
        "Your Free plan allows only 3 active menu items. Upgrade to Premium to add more.",
      );
    }

    const itemName = cleanString(req.body?.itemName, { field: "Item name", min: 2, max: 100 });
    const category = assertCategory(req.body?.category);
    const description = cleanString(req.body?.description, {
      field: "Description",
      min: 10,
      max: 1500,
    });
    const price = parsePrice(req.body?.price);
    const location = cleanString(req.body?.location, { field: "Location", min: 2, max: 120 });
    const images = validateImages(req.body?.images);

    const now = new Date();
    const item = {
      _id: newId(),
      vendorId,
      itemName,
      category,
      description,
      price,
      location,
      images,
      status: "pending",
      isAvailable: true,
      reviews: [],
      ratingAverage: 0,
      ratingCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await collections.menuItems.insertOne(item);

    res.status(201).json({
      message: "Menu item submitted for admin approval.",
      item: serializeMenuItem(item, req.user),
    });
  }),
);

vendorRouter.patch(
  "/menu/:id",
  asyncHandler(async (req, res) => {
    const item = await collections.menuItems.findOne({
      _id: req.params.id,
      vendorId: String(req.user._id),
    });
    if (!item) throw new HttpError(404, "Menu item not found.");

    const updates = {};

    if (req.body?.itemName !== undefined) {
      updates.itemName = cleanString(req.body.itemName, {
        field: "Item name",
        min: 2,
        max: 100,
      });
    }
    if (req.body?.category !== undefined) updates.category = assertCategory(req.body.category);
    if (req.body?.description !== undefined) {
      updates.description = cleanString(req.body.description, {
        field: "Description",
        min: 10,
        max: 1500,
      });
    }
    if (req.body?.price !== undefined) updates.price = parsePrice(req.body.price);
    if (req.body?.location !== undefined) {
      updates.location = cleanString(req.body.location, {
        field: "Location",
        min: 2,
        max: 120,
      });
    }
    if (req.body?.images !== undefined) updates.images = validateImages(req.body.images);

    if (Object.keys(updates).length === 0) {
      throw new HttpError(400, "No changes were provided.");
    }

    // Rejected items go back to the moderation queue once the vendor edits them.
    if (item.status === "rejected") {
      updates.status = "pending";
    }

    updates.updatedAt = new Date();
    await collections.menuItems.updateOne({ _id: item._id }, { $set: updates });
    const updated = await collections.menuItems.findOne({ _id: item._id });

    res.json({ message: "Menu item updated successfully.", item: serializeMenuItem(updated, req.user) });
  }),
);

vendorRouter.patch(
  "/menu/:id/availability",
  asyncHandler(async (req, res) => {
    const item = await collections.menuItems.findOne({
      _id: req.params.id,
      vendorId: String(req.user._id),
    });
    if (!item) throw new HttpError(404, "Menu item not found.");

    const isAvailable = Boolean(req.body?.isAvailable);
    const plan = effectivePlan(req.user);

    if (isAvailable && item.status !== "inactive") {
      const activeItems = await countActiveItems(String(req.user._id));
      if (plan !== "premium" && activeItems >= FREE_ACTIVE_LIMIT && !item.isAvailable) {
        throw new HttpError(
          403,
          "Your Free plan allows only 3 active menu items. Upgrade to Premium to activate more.",
        );
      }
    }

    await collections.menuItems.updateOne(
      { _id: item._id },
      { $set: { isAvailable, updatedAt: new Date() } },
    );

    res.json({ message: isAvailable ? "Item marked as available." : "Item marked as unavailable." });
  }),
);

vendorRouter.delete(
  "/menu/:id",
  asyncHandler(async (req, res) => {
    const result = await collections.menuItems.deleteOne({
      _id: req.params.id,
      vendorId: String(req.user._id),
    });
    if (result.deletedCount === 0) throw new HttpError(404, "Menu item not found.");
    res.json({ message: "Menu item deleted." });
  }),
);

vendorRouter.get(
  "/orders",
  asyncHandler(async (req, res) => {
    const filter = { vendorId: String(req.user._id) };
    if (req.query.status && req.query.status !== "all") {
      filter.status = String(req.query.status);
    }
    const orders = await collections.orders
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();
    res.json({ orders: await hydrateOrders(orders) });
  }),
);

vendorRouter.patch(
  "/orders/:id",
  asyncHandler(async (req, res) => {
    const action = String(req.body?.action || "");
    if (!["accept", "reject"].includes(action)) {
      throw new HttpError(400, "Choose either accept or reject for this order.");
    }

    const order = await collections.orders.findOne({
      _id: req.params.id,
      vendorId: String(req.user._id),
    });
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status !== "pending") {
      throw new HttpError(409, "Only pending orders can be accepted or rejected.");
    }

    const status = action === "accept" ? "accepted" : "rejected";
    const result = await collections.orders.updateOne(
      { _id: order._id, status: "pending" },
      { $set: { status, updatedAt: new Date() } },
    );

    if (result.modifiedCount === 0) {
      throw new HttpError(409, "This order has already been updated.");
    }

    const updated = await collections.orders.findOne({ _id: order._id });
    const [serialized] = await hydrateOrders([updated]);

    res.json({
      message: `Order ${status} successfully.`,
      order: serialized,
    });
  }),
);

vendorRouter.get(
  "/meta",
  asyncHandler(async (req, res) => {
    res.json({ categories: CATEGORIES });
  }),
);
