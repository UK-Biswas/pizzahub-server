import { auth } from "../src/lib/auth.js";
import {
  closeDB,
  collections,
  connectDB,
  ensureIndexes,
} from "../src/db/mongo.js";
import { env } from "../src/config/env.js";

const DEMO_PASSWORD = "Pizza@123";

// Demo vendors, menu items, orders and transactions are opt-in. The default
// setup only creates the required collections, indexes and the admin account,
// so a real deployment never contains placeholder business data.
const SEED_DEMO_DATA = /^(1|true|yes)$/i.test(process.env.SEED_DEMO_DATA || "");

const MENU_IMAGES = {
  classic:
    "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=80",
  veggie:
    "https://images.unsplash.com/photo-1571407970349-bc81e7e96d47?auto=format&fit=crop&w=1200&q=80",
  meat:
    "https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=1200&q=80",
  gourmet:
    "https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?auto=format&fit=crop&w=1200&q=80",
  sides:
    "https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?auto=format&fit=crop&w=1200&q=80",
  drinks:
    "https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=1200&q=80",
};

const REVIEW_AUTHORS = [
  {
    name: "Ayesha Rahman",
    comments: [
      "The crust was perfectly charred and every topping tasted fresh. Delivery arrived warm.",
      "Generous portions and a lovely balance of cheese and sauce. Will order again.",
      "Smelled incredible out of the box and tasted even better. A new favourite.",
    ],
  },
  {
    name: "Tanvir Hasan",
    comments: [
      "Ordered for a family dinner and everyone went back for seconds. Solid value.",
      "Rich flavour without being greasy. The kitchen clearly cares about quality.",
      "Really enjoyed this one - the seasoning is spot on and the base holds up well.",
    ],
  },
  {
    name: "Nusrat Jahan",
    comments: [
      "My go-to comfort order. Consistent every single time and always packed neatly.",
      "Loved the fresh herbs on top. Portion size is just right for two people.",
      "Great texture and a really tasty sauce. The vendor even added a handwritten note.",
    ],
  },
  {
    name: "Farhan Kabir",
    comments: [
      "Fast preparation and the order arrived exactly when promised. No complaints.",
      "Big flavours and a crispy edge. I appreciated the eco-friendly packaging too.",
      "Tried it on a friend's recommendation and it absolutely delivered.",
    ],
  },
];

function buildReviews(index) {
  const start = index % REVIEW_AUTHORS.length;
  return [5, 4, 5].map((rating, offset) => {
    const author = REVIEW_AUTHORS[(start + offset) % REVIEW_AUTHORS.length];
    return {
      id: `seed-review-${index}-${offset}`,
      userId: `seed-reviewer-${index}-${offset}`,
      name: author.name,
      image: null,
      rating,
      comment: author.comments[index % author.comments.length],
      createdAt: new Date(
        Date.now() - (index * 2 + offset + 2) * 24 * 60 * 60 * 1000,
      ).toISOString(),
    };
  });
}

const DEMO_ITEMS = [
  {
    id: "seed-classic-margherita",
    vendorEmail: "mario@napoli.com",
    itemName: "Margherita Classica",
    category: "Classic Pizzas",
    description:
      "San Marzano tomato sauce, fresh mozzarella, basil leaves and extra virgin olive oil on a stone-baked crust.",
    price: 12.99,
    location: "Downtown, Dhaka",
    images: [MENU_IMAGES.classic],
  },
  {
    id: "seed-classic-pepperoni",
    vendorEmail: "mario@napoli.com",
    itemName: "Double Pepperoni Classic",
    category: "Classic Pizzas",
    description:
      "Loaded with two layers of premium pepperoni, aged mozzarella and our signature tomato sauce.",
    price: 15.49,
    location: "Downtown, Dhaka",
    images: [MENU_IMAGES.meat],
  },
  {
    id: "seed-veg-garden",
    vendorEmail: "mario@napoli.com",
    itemName: "Garden Veggie Supreme",
    category: "Vegetarian Pizzas",
    description:
      "Roasted bell peppers, red onion, olives, cherry tomatoes, spinach and feta over a garlic cream base.",
    price: 14.25,
    location: "Downtown, Dhaka",
    images: [MENU_IMAGES.veggie],
  },
  {
    id: "seed-veg-truffle",
    vendorEmail: "giulia@verde.com",
    itemName: "Truffle Mushroom Bianca",
    category: "Vegetarian Pizzas",
    description:
      "Wild mushrooms, truffle oil, ricotta and mozzarella on a white garlic base. A quiet kind of luxurious.",
    price: 17.5,
    location: "Gulshan, Dhaka",
    images: [MENU_IMAGES.gourmet],
  },
  {
    id: "seed-meat-bbq",
    vendorEmail: "giulia@verde.com",
    itemName: "Smoky BBQ Meat Feast",
    category: "Meat Lovers",
    description:
      "Smoked chicken, beef strips, crispy bacon and caramelised onion with a bold hickory BBQ drizzle.",
    price: 18.75,
    location: "Gulshan, Dhaka",
    images: [MENU_IMAGES.meat],
  },
  {
    id: "seed-meat-tandoori",
    vendorEmail: "giulia@verde.com",
    itemName: "Tandoori Chicken Tikka",
    category: "Meat Lovers",
    description:
      "Char-grilled tandoori chicken, red onion, coriander and a cooling mint-yogurt swirl.",
    price: 16.9,
    location: "Gulshan, Dhaka",
    images: [MENU_IMAGES.meat],
  },
  {
    id: "seed-gourmet-burrata",
    vendorEmail: "mario@napoli.com",
    itemName: "Burrata & Prosciutto",
    category: "Specialty / Gourmet Pizzas",
    description:
      "Creamy burrata, prosciutto di Parma, rocket and balsamic glaze finished with shaved parmesan.",
    price: 21.0,
    location: "Downtown, Dhaka",
    images: [MENU_IMAGES.gourmet],
  },
  {
    id: "seed-gourmet-pesto",
    vendorEmail: "giulia@verde.com",
    itemName: "Pesto Pistachio Gourmet",
    category: "Specialty / Gourmet Pizzas",
    description:
      "Basil pesto base, mozzarella, crushed pistachio and lemon zest for a bright, nutty finish.",
    price: 19.4,
    location: "Gulshan, Dhaka",
    images: [MENU_IMAGES.gourmet],
  },
  {
    id: "seed-sides-garlic",
    vendorEmail: "mario@napoli.com",
    itemName: "Garlic Butter Knots",
    category: "Sides & Appetizers",
    description:
      "Six hand-tied dough knots brushed with garlic butter, parsley and a pinch of sea salt.",
    price: 6.5,
    location: "Downtown, Dhaka",
    images: [MENU_IMAGES.sides],
  },
  {
    id: "seed-sides-wings",
    vendorEmail: "giulia@verde.com",
    itemName: "Fiery Buffalo Wings",
    category: "Sides & Appetizers",
    description:
      "Eight crispy chicken wings tossed in buffalo sauce, served with blue cheese dip.",
    price: 9.75,
    location: "Gulshan, Dhaka",
    images: [MENU_IMAGES.sides],
  },
  {
    id: "seed-drink-lemonade",
    vendorEmail: "mario@napoli.com",
    itemName: "Sparkling Basil Lemonade",
    category: "Beverages & Desserts",
    description:
      "Fresh lemon, basil and sparkling water over ice. Refreshingly tart and lightly sweet.",
    price: 4.25,
    location: "Downtown, Dhaka",
    images: [MENU_IMAGES.drinks],
  },
  {
    id: "seed-drink-tiramisu",
    vendorEmail: "giulia@verde.com",
    itemName: "Classic Tiramisu",
    category: "Beverages & Desserts",
    description:
      "Espresso-soaked ladyfingers layered with mascarpone cream and a dusting of cocoa.",
    price: 7.9,
    location: "Gulshan, Dhaka",
    images: [MENU_IMAGES.drinks],
  },
];

async function findUser(email) {
  return collections.users.findOne({ email: email.toLowerCase() });
}

async function ensureUser({ name, email, password, role, businessName, plan }) {
  const existing = await findUser(email);
  if (existing) return existing;

  const result = await auth.api.signUpEmail({
    body: {
      name,
      email,
      password,
      role,
      ...(businessName ? { businessName } : {}),
    },
  });

  if (plan === "premium") {
    await collections.users.updateOne(
      { _id: result.user.id },
      {
        $set: {
          subscriptionPlan: "premium",
          subscriptionExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        },
      },
    );
  }

  return collections.users.findOne({ _id: result.user.id });
}

async function seed() {
  if (!env.mongodbUri) throw new Error("MONGODB_URI is required to seed the database.");
  if (!env.adminEmail || !env.adminPassword) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required to seed an admin account.");
  }

  await connectDB();
  await ensureIndexes();

  const admin = await ensureUser({
    name: env.adminName,
    email: env.adminEmail,
    password: env.adminPassword,
    role: "customer",
  });

  await collections.users.updateOne(
    { _id: admin._id },
    {
      $set: {
        role: "admin",
        isBlocked: false,
        subscriptionPlan: "free",
        updatedAt: new Date(),
      },
    },
  );

  const mario = SEED_DEMO_DATA
    ? await ensureUser({
        name: "Mario Rossi",
        email: "mario@napoli.com",
        password: DEMO_PASSWORD,
        role: "vendor",
        businessName: "Napoli Slice House",
        plan: "premium",
      })
    : null;

  const giulia = SEED_DEMO_DATA
    ? await ensureUser({
        name: "Giulia Bianchi",
        email: "giulia@verde.com",
        password: DEMO_PASSWORD,
        role: "vendor",
        businessName: "Verde Pizza Kitchen",
        plan: "free",
      })
    : null;

  const customer = SEED_DEMO_DATA
    ? await ensureUser({
        name: "Ayesha Rahman",
        email: "customer@pizzahub.com",
        password: DEMO_PASSWORD,
        role: "customer",
      })
    : null;

  if (!SEED_DEMO_DATA) {
    console.log("Database setup completed successfully.");
    console.log("----------------------------------------");
    console.log(`Admin: ${env.adminEmail}`);
    console.log(`Database: ${env.mongodbDb}`);
    console.log("Collections and indexes are ready. No demo data was inserted.");
    console.log("Set SEED_DEMO_DATA=true to load the optional demo marketplace.");
    console.log("----------------------------------------");
    return;
  }

  const vendorIdByEmail = {
    "mario@napoli.com": String(mario._id),
    "giulia@verde.com": String(giulia._id),
  };

  const now = new Date();
  let freeVendorActive = 0;

  for (const [index, item] of DEMO_ITEMS.entries()) {
    const vendorId = vendorIdByEmail[item.vendorEmail];

    // The Free plan is limited to three active menu items. The demo Free
    // vendor keeps three items published and three saved as unavailable.
    const isFreeVendor = item.vendorEmail === "giulia@verde.com";
    const isAvailable = !isFreeVendor || freeVendorActive < 3;
    if (isFreeVendor && isAvailable) freeVendorActive += 1;

    const reviews = buildReviews(index);
    const ratingAverage =
      Math.round((reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length) * 10) /
      10;

    await collections.menuItems.updateOne(
      { _id: item.id },
      {
        $set: {
          vendorId,
          itemName: item.itemName,
          category: item.category,
          description: item.description,
          price: item.price,
          location: item.location,
          images: item.images,
          status: "approved",
          isAvailable,
          ratingAverage,
          ratingCount: reviews.length,
          reviews,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
  }

  const existingOrders = await collections.orders.countDocuments({});
  if (existingOrders === 0) {
    const orderSeeds = [
      { itemId: "seed-classic-margherita", status: "accepted", daysAgo: 2 },
      { itemId: "seed-meat-bbq", status: "pending", daysAgo: 1 },
      { itemId: "seed-veg-garden", status: "accepted", daysAgo: 35 },
      { itemId: "seed-gourmet-burrata", status: "rejected", daysAgo: 65 },
      { itemId: "seed-sides-wings", status: "accepted", daysAgo: 95 },
      { itemId: "seed-drink-tiramisu", status: "cancelled", daysAgo: 120 },
    ];

    for (const [index, seedOrder] of orderSeeds.entries()) {
      const item = DEMO_ITEMS.find((entry) => entry.id === seedOrder.itemId);
      const createdAt = new Date(Date.now() - seedOrder.daysAgo * 24 * 60 * 60 * 1000);
      await collections.orders.updateOne(
        { _id: `seed-order-${index + 1}` },
        {
          $setOnInsert: {
            itemId: seedOrder.itemId,
            vendorId: vendorIdByEmail[item.vendorEmail],
            customerId: String(customer._id),
            deliveryDate: createdAt.toISOString().slice(0, 10),
            deliveryAddress: "House 12, Road 5, Banani, Dhaka",
            message: index === 1 ? "Please add extra chilli flakes." : "",
            status: seedOrder.status,
            createdAt,
            updatedAt: createdAt,
          },
        },
        { upsert: true },
      );
    }
  }

  await collections.transactions.updateOne(
    { stripeSessionId: "seed-premium-session" },
    {
      $setOnInsert: {
        _id: "seed-transaction-1",
        vendorId: String(mario._id),
        plan: "premium",
        amount: 9.99,
        currency: "usd",
        stripeSessionId: "seed-premium-session",
        stripeSubscriptionId: "seed-subscription",
        status: "paid",
        createdAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
        paidAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
      },
    },
    { upsert: true },
  );

  console.log("Demo data seeded successfully.");
  console.log("----------------------------------------");
  console.log(`Admin:    ${env.adminEmail}`);
  console.log(`Vendor:   mario@napoli.com / ${DEMO_PASSWORD} (Premium)`);
  console.log(`Vendor:   giulia@verde.com / ${DEMO_PASSWORD} (Free)`);
  console.log(`Customer: customer@pizzahub.com / ${DEMO_PASSWORD}`);
  console.log("----------------------------------------");
}

seed()
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDB();
  });
