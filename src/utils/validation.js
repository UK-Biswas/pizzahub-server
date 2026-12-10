import { HttpError } from "../middleware/auth.js";

export const CATEGORIES = [
  "Classic Pizzas",
  "Vegetarian Pizzas",
  "Meat Lovers",
  "Specialty / Gourmet Pizzas",
  "Sides & Appetizers",
  "Beverages & Desserts",
];

export const MENU_STATUSES = ["pending", "approved", "rejected", "inactive"];
export const ORDER_STATUSES = ["pending", "accepted", "rejected", "cancelled"];

export function cleanString(value, { field = "Field", min = 1, max = 2000 } = {}) {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} is required.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min) {
    throw new HttpError(400, `${field} must be at least ${min} characters.`);
  }
  if (trimmed.length > max) {
    throw new HttpError(400, `${field} must be at most ${max} characters.`);
  }
  return trimmed;
}

export function optionalString(value, { field = "Field", max = 500 } = {}) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be text.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new HttpError(400, `${field} must be at most ${max} characters.`);
  }
  return trimmed;
}

export function parsePrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price <= 0) {
    throw new HttpError(400, "Price must be a positive number.");
  }
  if (price > 100000) {
    throw new HttpError(400, "Price is too large.");
  }
  return Math.round(price * 100) / 100;
}

export function assertCategory(value) {
  if (!CATEGORIES.includes(value)) {
    throw new HttpError(400, "Please choose a valid menu category.");
  }
  return value;
}

export function assertMenuStatus(value) {
  if (!MENU_STATUSES.includes(value)) {
    throw new HttpError(400, "Invalid menu item status.");
  }
  return value;
}

export function parsePagination(query) {
  const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
  const requestedLimit = Number.parseInt(query.limit ?? "12", 10) || 12;
  const limit = Math.min(48, Math.max(1, requestedLimit));
  return { page, limit, skip: (page - 1) * limit };
}

export function isValidHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function newId() {
  return crypto.randomUUID();
}

export function serializeMenuItem(item, vendor) {
  const reviews = Array.isArray(item.reviews) ? item.reviews : [];
  return {
    id: String(item._id),
    vendorId: item.vendorId,
    itemName: item.itemName,
    category: item.category,
    description: item.description,
    price: item.price,
    location: item.location,
    images: item.images ?? [],
    image: item.images?.[0] ?? null,
    status: item.status,
    isAvailable: item.isAvailable !== false,
    createdAt: item.createdAt,
    ratingAverage: item.ratingAverage ?? 0,
    ratingCount: item.ratingCount ?? 0,
    reviews: reviews.map((review) => ({ ...review, _id: undefined })),
    vendor: vendor
      ? {
          id: String(vendor._id),
          name: vendor.businessName || vendor.name,
          ownerName: vendor.name,
          image: vendor.image ?? null,
          businessName: vendor.businessName ?? null,
          subscriptionPlan:
            vendor.subscriptionPlan === "premium" &&
            (!vendor.subscriptionExpiresAt ||
              new Date(vendor.subscriptionExpiresAt).getTime() > Date.now())
              ? "premium"
              : "free",
        }
      : null,
  };
}
