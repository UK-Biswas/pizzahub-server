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
  await ensureCollections();
  await ensureIndexes();
  return db;
}

// Explicitly create every collection the application expects. MongoDB creates
// collections lazily, but doing this up front makes a fresh deployment
// predictable and keeps the Atlas cluster organised.
export const REQUIRED_COLLECTIONS = [
  "user",
  "session",
  "account",
  "verification",
  "menuItems",
  "orders",
  "transactions",
];

export async function ensureCollections() {
  const existing = await db.listCollections({}, { nameOnly: true }).toArray();
  const names = new Set(existing.map((collection) => collection.name));

  await Promise.all(
    REQUIRED_COLLECTIONS.filter((name) => !names.has(name)).map(async (name) => {
      try {
        await db.createCollection(name);
      } catch (error) {
        if (error?.codeName !== "NamespaceExists") throw error;
      }
    }),
  );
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
