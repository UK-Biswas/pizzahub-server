import { MongoClient } from "mongodb";
import { env } from "../config/env.js";

export const mongoClient = new MongoClient(env.mongodbUri, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 15000,
});

export const db = mongoClient.db(env.mongodbDb);

export const collections = {
  users: db.collection("user"),
  sessions: db.collection("session"),
  accounts: db.collection("account"),
  menuItems: db.collection("menuItems"),
  orders: db.collection("orders"),
  transactions: db.collection("transactions"),
};

export async function connectDB() {
  await mongoClient.connect();
  await ensureIndexes();
  return db;
}

export async function ensureIndexes() {
  await Promise.all([
    collections.menuItems.createIndex({ vendorId: 1 }),
    collections.menuItems.createIndex({ status: 1, isAvailable: 1 }),
    collections.menuItems.createIndex({ category: 1 }),
    collections.menuItems.createIndex({ price: 1 }),
    collections.menuItems.createIndex({ createdAt: -1 }),
    collections.menuItems.createIndex({ itemName: "text", description: "text" }),
    collections.orders.createIndex({ customerId: 1, createdAt: -1 }),
    collections.orders.createIndex({ vendorId: 1, createdAt: -1 }),
    collections.orders.createIndex({ itemId: 1, deliveryDate: 1, status: 1 }),
    collections.transactions.createIndex({ vendorId: 1, createdAt: -1 }),
    collections.transactions.createIndex(
      { stripeSessionId: 1 },
      { unique: true, partialFilterExpression: { stripeSessionId: { $type: "string" } } },
    ),
  ]);
}

export async function closeDB() {
  await mongoClient.close();
}
