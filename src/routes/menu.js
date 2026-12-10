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
  cleanString,
  escapeRegex,
  newId,
  parsePagination,
  serializeMenuItem,
} from "../utils/validation.js";

export const menuRouter = Router();

const PUBLIC_FILTER = { status: "approved", isAvailable: true };

function buildSort(sort) {
  const premiumFirst = { premiumRank: -1 };
  switch (sort) {
    case "price_asc":
      return { ...premiumFirst, price: 1, createdAt: -1 };
    case "price_desc":
      return { ...premiumFirst, price: -1, createdAt: -1 };
    case "name_asc":
      return { ...premiumFirst, itemName: 1 };
    case "rating":
      return { ...premiumFirst, ratingAverage: -1, ratingCount: -1 };
    case "newest":
    default:
      return { ...premiumFirst, createdAt: -1 };
  }
}

async function attachVendors(items) {
  const vendorIds = Array.from(new Set(items.map((item) => item.vendorId)));
  if (vendorIds.length === 0) return items.map((item) => serializeMenuItem(item, null));

  const vendors = await collections.users
    .find({ _id: { $in: vendorIds } })
    .project({ name: 1, businessName: 1, image: 1, subscriptionPlan: 1, subscriptionExpiresAt: 1 })
    .toArray();

  const vendorMap = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));
  return items.map((item) => serializeMenuItem(item, vendorMap.get(String(item.vendorId)) ?? null));
}

menuRouter.get(
  "/categories",
  asyncHandler(async (req, res) => {
    const counts = await collections.menuItems
      .aggregate([
        { $match: PUBLIC_FILTER },
        { $group: { _id: "$category", count: { $sum: 1 } } },
      ])
      .toArray();

    const countMap = new Map(counts.map((entry) => [entry._id, entry.count]));
    res.json({
      categories: CATEGORIES.map((name) => ({ name, count: countMap.get(name) ?? 0 })),
    });
  }),
);

menuRouter.get(
  "/locations",
  asyncHandler(async (req, res) => {
    const locations = await collections.menuItems.distinct("location", PUBLIC_FILTER);
    res.json({ locations: locations.filter(Boolean).sort() });
  }),
);

menuRouter.get(
  "/featured",
  asyncHandler(async (req, res) => {
    const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 8));
    const items = await collections.menuItems
      .aggregate([
        { $match: PUBLIC_FILTER },
        {
          $lookup: {
            from: "user",
            localField: "vendorId",
            foreignField: "_id",
            as: "vendorDoc",
          },
        },
        { $unwind: { path: "$vendorDoc", preserveNullAndEmptyArrays: true } },
        {
          $addFields: {
            premiumRank: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$vendorDoc.subscriptionPlan", "premium"] },
                    {
                      $or: [
                        { $eq: ["$vendorDoc.subscriptionExpiresAt", null] },
                        { $gt: ["$vendorDoc.subscriptionExpiresAt", new Date()] },
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
        { $sort: { premiumRank: -1, createdAt: -1 } },
        { $limit: limit },
      ])
      .toArray();

    const itemsWithVendor = await attachVendors(items);
    res.json({ items: itemsWithVendor });
  }),
);

menuRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const { search, category, location, vendorId, minPrice, maxPrice, sort } = req.query;

    const match = { ...PUBLIC_FILTER };

    if (search) {
      const pattern = new RegExp(escapeRegex(String(search).trim()), "i");
      match.$or = [{ itemName: pattern }, { description: pattern }];
    }

    if (category && category !== "all") {
      if (!CATEGORIES.includes(String(category))) {
        throw new HttpError(400, "Invalid category filter.");
      }
      match.category = String(category);
    }

    if (location && location !== "all") {
      match.location = new RegExp(escapeRegex(String(location).trim()), "i");
    }

    if (vendorId) {
      match.vendorId = String(vendorId);
    }

    const min = Number(minPrice);
    const max = Number(maxPrice);
    if (Number.isFinite(min) && min > 0) match.price = { ...(match.price ?? {}), $gte: min };
    if (Number.isFinite(max) && max > 0) match.price = { ...(match.price ?? {}), $lte: max };

    const pipeline = [
      { $match: match },
      {
        $lookup: {
          from: "user",
          localField: "vendorId",
          foreignField: "_id",
          as: "vendorDoc",
        },
      },
      { $unwind: { path: "$vendorDoc", preserveNullAndEmptyArrays: true } },
      {
        $addFields: {
          premiumRank: {
            $cond: [{ $eq: ["$vendorDoc.subscriptionPlan", "premium"] }, 1, 0],
          },
        },
      },
      { $sort: buildSort(String(sort || "newest")) },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: limit }],
          meta: [{ $count: "total" }],
        },
      },
    ];

    const [result] = await collections.menuItems.aggregate(pipeline).toArray();
    const total = result?.meta?.[0]?.total ?? 0;
    const items = await attachVendors(result?.items ?? []);

    res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }),
);

menuRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const item = await collections.menuItems.findOne({ _id: req.params.id });

    if (!item) {
      throw new HttpError(404, "Menu item not found.");
    }

    if (item.status !== "approved" || item.isAvailable === false) {
      throw new HttpError(404, "This menu item is not available right now.");
    }

    const vendor = await collections.users.findOne(
      { _id: item.vendorId },
      { projection: { name: 1, businessName: 1, image: 1, subscriptionPlan: 1, subscriptionExpiresAt: 1 } },
    );

    const related = await collections.menuItems
      .find({
        ...PUBLIC_FILTER,
        _id: { $ne: item._id },
        category: item.category,
      })
      .sort({ createdAt: -1 })
      .limit(4)
      .toArray();

    res.json({
      item: serializeMenuItem(item, vendor),
      related: await attachVendors(related),
    });
  }),
);

menuRouter.get(
  "/:id/reviews",
  asyncHandler(async (req, res) => {
    const item = await collections.menuItems.findOne(
      { _id: req.params.id },
      { projection: { reviews: 1, ratingAverage: 1, ratingCount: 1 } },
    );
    if (!item) throw new HttpError(404, "Menu item not found.");
    res.json({
      reviews: (item.reviews ?? []).slice().reverse(),
      ratingAverage: item.ratingAverage ?? 0,
      ratingCount: item.ratingCount ?? 0,
    });
  }),
);

menuRouter.post(
  "/:id/reviews",
  requireAuth,
  requireRole("customer"),
  asyncHandler(async (req, res) => {
    const item = await collections.menuItems.findOne({ _id: req.params.id });
    if (!item) throw new HttpError(404, "Menu item not found.");

    const rating = Number(req.body?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new HttpError(400, "Rating must be a whole number between 1 and 5.");
    }
    const comment = cleanString(req.body?.comment, {
      field: "Review comment",
      min: 3,
      max: 600,
    });

    const deliveredOrder = await collections.orders.findOne({
      itemId: String(item._id),
      customerId: String(req.user._id),
      status: "accepted",
    });
    if (!deliveredOrder) {
      throw new HttpError(403, "You can review an item only after an order is accepted.");
    }

    const alreadyReviewed = (item.reviews ?? []).some(
      (review) => review.userId === String(req.user._id),
    );
    if (alreadyReviewed) {
      throw new HttpError(409, "You have already reviewed this menu item.");
    }

    const review = {
      id: newId(),
      userId: String(req.user._id),
      name: req.user.name,
      image: req.user.image ?? null,
      rating,
      comment,
      createdAt: new Date().toISOString(),
    };

    const reviews = [...(item.reviews ?? []), review];
    const ratingAverage =
      Math.round(
        (reviews.reduce((sum, entry) => sum + entry.rating, 0) / reviews.length) * 10,
      ) / 10;

    await collections.menuItems.updateOne(
      { _id: item._id },
      {
        $set: {
          reviews,
          ratingAverage,
          ratingCount: reviews.length,
          updatedAt: new Date(),
        },
      },
    );

    res.status(201).json({ message: "Thanks for your review!", review, ratingAverage });
  }),
);

menuRouter.get(
  "/vendor/:vendorId",
  asyncHandler(async (req, res) => {
    const vendor = await collections.users.findOne(
      { _id: req.params.vendorId, role: "vendor" },
      {
        projection: {
          name: 1,
          businessName: 1,
          image: 1,
          subscriptionPlan: 1,
          subscriptionExpiresAt: 1,
          createdAt: 1,
        },
      },
    );
    if (!vendor) throw new HttpError(404, "Vendor not found.");

    const items = await collections.menuItems.countDocuments({
      vendorId: String(vendor._id),
      ...PUBLIC_FILTER,
    });

    res.json({
      vendor: {
        id: String(vendor._id),
        name: vendor.businessName || vendor.name,
        ownerName: vendor.name,
        image: vendor.image ?? null,
        plan: effectivePlan(vendor),
        joinedAt: vendor.createdAt,
        itemCount: items,
      },
    });
  }),
);
