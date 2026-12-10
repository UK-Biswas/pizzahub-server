import { Router } from "express";
import { collections } from "../db/mongo.js";
import {
  HttpError,
  asyncHandler,
  requireAuth,
  requireRole,
} from "../middleware/auth.js";
import {
  cleanString,
  isIsoDate,
  newId,
  optionalString,
  todayIso,
} from "../utils/validation.js";
import { hydrateOrders, monthlyOrderSeries } from "../utils/orders.js";

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

ordersRouter.get(
  "/stats",
  requireRole("customer"),
  asyncHandler(async (req, res) => {
    const customerId = String(req.user._id);

    const [total, pending, accepted, rejected, cancelled, recent] = await Promise.all([
      collections.orders.countDocuments({ customerId }),
      collections.orders.countDocuments({ customerId, status: "pending" }),
      collections.orders.countDocuments({ customerId, status: "accepted" }),
      collections.orders.countDocuments({ customerId, status: "rejected" }),
      collections.orders.countDocuments({ customerId, status: "cancelled" }),
      collections.orders.find({ customerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    res.json({
      stats: { total, pending, accepted, rejected, cancelled },
      orderSeries: await monthlyOrderSeries({ customerId }),
      recentOrders: await hydrateOrders(recent),
    });
  }),
);

ordersRouter.get(
  "/mine",
  requireRole("customer"),
  asyncHandler(async (req, res) => {
    const filter = { customerId: String(req.user._id) };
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

ordersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const order = await collections.orders.findOne({ _id: req.params.id });
    if (!order) throw new HttpError(404, "Order not found.");

    const isOwner = order.customerId === String(req.user._id);
    const isVendor = order.vendorId === String(req.user._id);
    const isAdmin = req.user.role === "admin";

    if (!isOwner && !isVendor && !isAdmin) {
      throw new HttpError(403, "You cannot view this order.");
    }

    const [serialized] = await hydrateOrders([order]);
    res.json({ order: serialized });
  }),
);

ordersRouter.post(
  "/",
  requireRole("customer"),
  asyncHandler(async (req, res) => {
    const itemId = String(req.body?.itemId || "");
    if (!itemId) throw new HttpError(400, "Please choose a menu item to order.");

    const deliveryDate = String(req.body?.deliveryDate || "");
    if (!isIsoDate(deliveryDate)) {
      throw new HttpError(400, "Please provide a valid delivery date.");
    }
    if (deliveryDate < todayIso()) {
      throw new HttpError(400, "The delivery date cannot be in the past.");
    }

    const deliveryAddress = cleanString(req.body?.deliveryAddress, {
      field: "Delivery address",
      min: 10,
      max: 300,
    });
    const message = optionalString(req.body?.message, {
      field: "Additional message",
      max: 500,
    });

    const item = await collections.menuItems.findOne({ _id: itemId });
    if (!item) throw new HttpError(404, "Menu item not found.");
    if (item.status !== "approved" || item.isAvailable === false) {
      throw new HttpError(400, "This menu item is not available for ordering.");
    }
    if (item.vendorId === String(req.user._id)) {
      throw new HttpError(403, "You cannot order your own menu item.");
    }

    const duplicate = await collections.orders.findOne({
      itemId,
      customerId: String(req.user._id),
      deliveryDate,
      status: { $in: ["pending", "accepted"] },
    });
    if (duplicate) {
      throw new HttpError(
        409,
        "You already have an active order for this item on the selected delivery date.",
      );
    }

    const now = new Date();
    const order = {
      _id: newId(),
      itemId,
      vendorId: item.vendorId,
      customerId: String(req.user._id),
      deliveryDate,
      deliveryAddress,
      message,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };

    await collections.orders.insertOne(order);
    const [serialized] = await hydrateOrders([order]);

    res.status(201).json({
      message: "Order placed successfully. The vendor will review it shortly.",
      order: serialized,
    });
  }),
);

ordersRouter.patch(
  "/:id/cancel",
  requireRole("customer"),
  asyncHandler(async (req, res) => {
    const order = await collections.orders.findOne({
      _id: req.params.id,
      customerId: String(req.user._id),
    });
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status !== "pending") {
      throw new HttpError(409, "Only pending orders can be cancelled.");
    }

    const result = await collections.orders.updateOne(
      { _id: order._id, status: "pending" },
      { $set: { status: "cancelled", updatedAt: new Date() } },
    );
    if (result.modifiedCount === 0) {
      throw new HttpError(409, "This order can no longer be cancelled.");
    }

    const updated = await collections.orders.findOne({ _id: order._id });
    const [serialized] = await hydrateOrders([updated]);

    res.json({ message: "Order cancelled successfully.", order: serialized });
  }),
);
