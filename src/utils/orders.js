import { collections } from "../db/mongo.js";

export function serializeOrder(order, item, customer, vendor) {
  return {
    id: String(order._id),
    itemId: order.itemId,
    vendorId: order.vendorId,
    customerId: order.customerId,
    deliveryDate: order.deliveryDate,
    deliveryAddress: order.deliveryAddress,
    message: order.message ?? "",
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt ?? null,
    item: item
      ? {
          id: String(item._id),
          itemName: item.itemName,
          image: item.images?.[0] ?? null,
          price: item.price,
          category: item.category,
        }
      : null,
    vendor: vendor
      ? {
          id: String(vendor._id),
          name: vendor.businessName || vendor.name,
          ownerName: vendor.name,
          image: vendor.image ?? null,
        }
      : null,
    customer: customer
      ? {
          id: String(customer._id),
          name: customer.name,
          email: customer.email,
          image: customer.image ?? null,
        }
      : null,
  };
}

export async function hydrateOrders(orders) {
  if (orders.length === 0) return [];

  const itemIds = Array.from(new Set(orders.map((order) => order.itemId)));
  const userIds = Array.from(
    new Set(orders.flatMap((order) => [order.customerId, order.vendorId])),
  );

  const [items, users] = await Promise.all([
    collections.menuItems
      .find({ _id: { $in: itemIds } })
      .project({ itemName: 1, images: 1, price: 1, category: 1 })
      .toArray(),
    collections.users
      .find({ _id: { $in: userIds } })
      .project({ name: 1, email: 1, image: 1, businessName: 1 })
      .toArray(),
  ]);

  const itemMap = new Map(items.map((item) => [String(item._id), item]));
  const userMap = new Map(users.map((user) => [String(user._id), user]));

  return orders.map((order) =>
    serializeOrder(
      order,
      itemMap.get(String(order.itemId)) ?? null,
      userMap.get(String(order.customerId)) ?? null,
      userMap.get(String(order.vendorId)) ?? null,
    ),
  );
}

export function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function lastSixMonths() {
  const months = [];
  const now = new Date();
  for (let index = 5; index >= 0; index -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    months.push({
      key: monthKey(date),
      label: date.toLocaleString("en-US", { month: "short" }),
      start: date,
      end: new Date(date.getFullYear(), date.getMonth() + 1, 1),
    });
  }
  return months;
}

export async function monthlyOrderSeries(filter) {
  const months = lastSixMonths();
  const counts = await collections.orders
    .aggregate([
      { $match: { ...filter, createdAt: { $gte: months[0].start } } },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();

  return months.map((month) => {
    const [year, monthNumber] = month.key.split("-");
    const found = counts.find(
      (entry) =>
        entry._id.year === Number(year) && entry._id.month === Number(monthNumber),
    );
    return { month: month.label, orders: found?.count ?? 0 };
  });
}
