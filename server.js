import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { MongoClient, ObjectId } from "mongodb";
import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const scrypt = promisify(derive);
const mongo = new MongoClient(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017");
await mongo.connect();
const db = mongo.db(process.env.MONGODB_DB || "inkwell");
const users = db.collection("users");
const sessions = db.collection("sessions");
const posts = db.collection("posts");
await Promise.all([
  users.createIndex({ email: 1 }, { unique: true }),
  sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  posts.createIndex({ status: 1, createdAt: -1 }),
  posts.createIndex({ authorId: 1, createdAt: -1 }),
]);

const app = express();
const production = process.env.NODE_ENV === "production";
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      imgSrc: ["'self'", "https:", "http:", "data:"],
      styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      upgradeInsecureRequests: production ? [] : null,
    },
  },
}));
app.use("/api", express.json({ limit: "256kb" }));
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (["POST", "PATCH", "DELETE"].includes(req.method) && !req.is("application/json")) {
    return res.status(415).json({ error: "Send application/json." });
  }
  next();
});

const cookieOptions = { httpOnly: true, sameSite: "lax", secure: production, path: "/" };
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
const id = (value) => /^[a-f0-9]{24}$/i.test(value || "") ? new ObjectId(value) : null;
const publicUser = ({ _id, name, email, createdAt }) => ({ id: _id.toString(), name, email, createdAt });
const publicPost = ({ _id, ...post }) => ({ id: _id.toString(), ...post });
const trim = (value) => typeof value === "string" ? value.trim() : "";
const error = (res, status, error) => res.status(status).json({ error });

function sessionKey(req) {
  const match = (req.headers.cookie || "").match(/(?:^|;\s*)inkwell_session=([a-f0-9]{64})(?:;|$)/);
  return match ? tokenHash(match[1]) : null;
}

async function identify(req, res, next) {
  const key = sessionKey(req);
  const session = key && await sessions.findOne({ _id: key, expiresAt: { $gt: new Date() } });
  const user = session && await users.findOne({ _id: session.userId }, { projection: { passwordHash: 0, salt: 0 } });
  req.user = user ? publicUser(user) : null;
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return error(res, 401, "Please log in.");
  next();
}

async function startSession(req, res, user, status) {
  const prior = sessionKey(req);
  if (prior) await sessions.deleteOne({ _id: prior });
  const token = randomBytes(32).toString("hex");
  const maxAge = 7 * 86400000;
  await sessions.insertOne({ _id: tokenHash(token), userId: user._id, expiresAt: new Date(Date.now() + maxAge) });
  res.cookie("inkwell_session", token, { ...cookieOptions, maxAge });
  return res.status(status).json(publicUser(user));
}

const limitAuth = rateLimit({ windowMs: 15 * 60000, limit: 25, message: { error: "Try again in a few minutes." } });
app.get("/api/health", async (_req, res) => {
  await db.command({ ping: 1 });
  res.json({ status: "ok" });
});
app.post("/api/register", limitAuth, async (req, res) => {
  const name = trim(req.body?.name);
  const email = trim(req.body?.email).toLowerCase();
  const password = req.body?.password;
  if (name.length < 2 || name.length > 80 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ||
      typeof password !== "string" || password.length < 8 || password.length > 128 ||
      !/[a-z]/i.test(password) || !/\d/.test(password)) {
    return error(res, 400, "Use a valid name and email and an 8–128 character password containing letters and numbers.");
  }
  const salt = randomBytes(16).toString("hex");
  const passwordHash = (await scrypt(password, salt, 64)).toString("hex");
  const user = { _id: new ObjectId(), name, email, salt, passwordHash, createdAt: new Date() };
  try {
    await users.insertOne(user);
  } catch (err) {
    if (err.code === 11000) return error(res, 409, "An account with this email already exists.");
    throw err;
  }
  await startSession(req, res, user, 201);
});
app.post("/api/login", limitAuth, async (req, res) => {
  const email = trim(req.body?.email).toLowerCase();
  const password = req.body?.password;
  if (typeof password !== "string" || password.length > 128 || email.length > 254) {
    return error(res, 401, "Invalid email or password.");
  }
  const user = await users.findOne({ email });
  const hash = await scrypt(password, user?.salt || "inkwell-login-placeholder", 64);
  if (!user || !timingSafeEqual(hash, Buffer.from(user.passwordHash, "hex"))) {
    return error(res, 401, "Invalid email or password.");
  }
  await startSession(req, res, user, 200);
});
app.post("/api/logout", async (req, res) => {
  const key = sessionKey(req);
  if (key) await sessions.deleteOne({ _id: key });
  res.clearCookie("inkwell_session", cookieOptions).status(204).end();
});

app.use("/api", identify);
app.get("/api/me", requireUser, (req, res) => res.json(req.user));

const categories = ["Technology", "HTML", "CSS", "JavaScript", "Career", "Lifestyle", "Other"];
function validatePost(input) {
  const title = trim(input?.title);
  const content = trim(input?.content);
  const coverUrl = trim(input?.coverUrl);
  const { category, status } = input || {};
  if (title.length < 5 || title.length > 120 || !content || content.length > 30000 ||
      !categories.includes(category) || !["draft", "published"].includes(status) ||
      (status === "published" && content.split(/\s+/).length < 20)) return null;
  if (coverUrl) {
    const parsed = URL.parse(coverUrl);
    if (!parsed || !["http:", "https:"].includes(parsed.protocol) ||
        parsed.username || parsed.password || coverUrl.length > 2048) return null;
  }
  return { title, content, coverUrl, category, status };
}

app.get("/api/posts", async (_req, res) => {
  const result = await posts.find({ status: "published" }).sort({ createdAt: -1 }).toArray();
  res.json(result.map(publicPost));
});
app.get("/api/my/posts", requireUser, async (req, res) => {
  const result = await posts.find({ authorId: req.user.id }).sort({ createdAt: -1 }).toArray();
  res.json(result.map(publicPost));
});
app.get("/api/posts/:id", async (req, res) => {
  const visible = [{ status: "published" }];
  if (req.user) visible.push({ authorId: req.user.id });
  const post = await posts.findOne({ _id: id(req.params.id), $or: visible });
  if (!post) return error(res, 404, "Post not found.");
  res.json(publicPost(post));
});
app.post("/api/posts", requireUser, async (req, res) => {
  const fields = validatePost(req.body);
  if (!fields) return error(res, 400, "Check the title, content, category and cover URL.");
  const now = new Date();
  const post = {
    _id: new ObjectId(), ...fields, authorId: req.user.id,
    authorName: req.user.name, createdAt: now, updatedAt: now,
  };
  await posts.insertOne(post);
  res.status(201).json(publicPost(post));
});
app.patch("/api/posts/:id", requireUser, async (req, res) => {
  const fields = validatePost(req.body);
  if (!fields) return error(res, 400, "Check the title, content, category and cover URL.");
  const post = await posts.findOneAndUpdate(
    { _id: id(req.params.id), authorId: req.user.id },
    { $set: { ...fields, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!post) return error(res, 404, "Post not found.");
  res.json(publicPost(post));
});
app.delete("/api/posts/:id", requireUser, async (req, res) => {
  const result = await posts.deleteOne({ _id: id(req.params.id), authorId: req.user.id });
  if (!result.deletedCount) return error(res, 404, "Post not found.");
  res.status(204).end();
});
app.use("/api", (_req, res) => error(res, 404, "Endpoint not found."));

const site = fileURLToPath(new URL("./public/", import.meta.url));
app.get(["/dashboard.html", "/create.html", "/profile.html"], identify, (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!req.user) return res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl.slice(1))}`);
  res.sendFile(req.path.slice(1).toLowerCase(), { root: site });
});
app.get(["/", "/index.html", "/login.html", "/register.html", "/post.html"], (req, res) => {
  res.sendFile(req.path === "/" ? "index.html" : req.path.slice(1).toLowerCase(), { root: site });
});
for (const folder of ["css", "js"]) app.use("/" + folder, express.static(site + folder));
app.use((err, _req, res, _next) => {
  if (err.status === 400 || err.status === 413) return error(res, err.status, "Invalid request body.");
  console.error(err.name, err.code || "");
  error(res, 500, "Something went wrong. Please try again.");
});
const server = app.listen(process.env.PORT || 3000, "0.0.0.0", () => {
  console.log("Inkwell is listening on port " + server.address().port);
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => server.close(async () => { await mongo.close(); }));
}
