import { Router } from "express";
import multer from "multer";
import { env } from "../config/env.js";
import { HttpError, asyncHandler, requireAuth } from "../middleware/auth.js";

export const uploadRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new HttpError(400, "Only image files can be uploaded."));
    }
    cb(null, true);
  },
});

async function uploadToImgbb(buffer, name) {
  if (!env.imgbbApiKey) {
    throw new HttpError(
      503,
      "Image hosting is not configured. Please add IMGBB_API_KEY on the server.",
    );
  }

  const form = new FormData();
  form.append("image", buffer.toString("base64"));
  form.append("name", name.replace(/\.[^.]+$/, "").slice(0, 32) || "pizzahub-image");

  const response = await fetch(
    `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.imgbbApiKey)}`,
    { method: "POST", body: form },
  );

  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.success) {
    const code = payload?.error?.code;
    if (code === 103) {
      throw new HttpError(
        502,
        "Image hosting rejected the upload. Please check that IMGBB_API_KEY is valid and active.",
      );
    }
    throw new HttpError(
      502,
      payload?.error?.message || "Image upload failed. Please try again.",
    );
  }

  return payload.data.display_url || payload.data.url;
}

uploadRouter.post(
  "/",
  requireAuth,
  upload.single("image"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, "Please choose an image file to upload.");
    }

    const url = await uploadToImgbb(req.file.buffer, req.file.originalname || "pizzahub");
    res.status(201).json({ message: "Image uploaded successfully.", url });
  }),
);
