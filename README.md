# Inkwell

Inkwell is a responsive community blog built for the Codomax Full Stack Web Development internship. Readers can browse published stories, filter by category, and search by title, author, or content. Writers can save drafts, publish, edit, and delete posts from a private dashboard.

## Run locally

1. Install Node.js 22 or later and start a local MongoDB server, or use an existing MongoDB Atlas cluster.
2. Copy `.env.example` to `.env`. Set `MONGODB_URI` and optionally `MONGODB_DB` and `PORT`.
3. Run `npm ci` and `npm start`.
4. Open `http://localhost:3000`. Register an account and publish a post to populate the feed.

The frontend uses the original HTML, CSS, and JavaScript. Express serves both the pages and API from one origin. MongoDB stores accounts, posts, and expiring sessions. Passwords use salted scrypt, and the browser holds an opaque session token in an HttpOnly cookie. Write operations check ownership in the database query. Data from the Module 01 browser demo stays in its original browser storage. Create a server account and copy any posts you want to keep.

## REST API

| Method and path | Purpose |
| --- | --- |
| GET /api/health | Verify the server can reach MongoDB |
| POST /api/register, POST /api/login | Create an account or sign in |
| GET /api/me, POST /api/logout | Read the signed-in profile or end the session |
| GET /api/posts, GET /api/posts/:id | Browse published posts or read an individual post |
| GET /api/my/posts | List the signed-in author's drafts and published posts |
| POST /api/posts | Create a draft or publish a story |
| PATCH /api/posts/:id, DELETE /api/posts/:id | Update or delete your own post |

## Deploy on Render

Push the project to a reviewable GitHub branch or repository. In Render, create a Blueprint from it using `render.yaml` and enter the Atlas connection string as `MONGODB_URI`. Configure Atlas to allow the Render service to connect. Keep the connection string in Render's environment settings. After deployment, open the service URL and confirm that `/api/health` returns `{"status":"ok"}`. Register, publish, and check the public post in a signed-out window.

## Internship milestones

- **02 — Backend Development** — Express REST API for registration, login, and blog creation, connected to the original pages.
- **03 — Database Integration** — MongoDB persistence and individual post pages.
- **04 — CRUD Operations** — Create, read, edit, and delete posts, with search and category filters.
- **05 — Authentication & Dashboard** — Expiring sessions, guarded pages, owner-only dashboard and edits, profile, and logout.
- **06 — Final Project & Deployment** — Responsive frontend, deployment configuration, and setup documentation.
