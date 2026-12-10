import { Router } from "express";
import { collections } from "../db/mongo.js";
import {
  HttpError,
  asyncHandler,
  publicUser,
  requireAuth,
} from "../middleware/auth.js";
import { cleanString, isValidHttpUrl, optionalString } from "../utils/validation.js";

export const meRouter = Router();

meRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: publicUser(req.user) });
  }),
);

meRouter.patch(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const updates = {};

    if (req.body?.name !== undefined) {
      updates.name = cleanString(req.body.name, { field: "Full name", min: 2, max: 80 });
    }

    if (req.body?.image !== undefined) {
      const image = optionalString(req.body.image, { field: "Profile image", max: 500 });
      if (image && !isValidHttpUrl(image)) {
        throw new HttpError(400, "Profile image must be a valid URL.");
      }
      updates.image = image || null;
    }

    if (req.body?.businessName !== undefined) {
      if (req.user.role !== "vendor") {
        throw new HttpError(403, "Only vendors can set a business name.");
      }
      updates.businessName = optionalString(req.body.businessName, {
        field: "Business name",
        max: 100,
      });
    }

    // Role, subscription and moderation fields are intentionally ignored so a
    // user can never escalate their own privileges through this endpoint.
    if (Object.keys(updates).length === 0) {
      throw new HttpError(400, "No editable fields were provided.");
    }

    updates.updatedAt = new Date();
    await collections.users.updateOne({ _id: req.user._id }, { $set: updates });
    const updated = await collections.users.findOne({ _id: req.user._id });

    res.json({ message: "Profile updated successfully.", user: publicUser(updated) });
  }),
);
