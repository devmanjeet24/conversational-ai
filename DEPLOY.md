# Docker, CI/CD and deploy

Steps are in simple English, short notes in Hinglish. **Nothing is deployed yet:** this file says how to do it.

| Part | Where | Cost |
|---|---|---|
| Website | Vercel, built from `main` | Free plan is for non-commercial use |
| API server | Render, runs our Docker image | Free plan sleeps after 15 minutes; the next request takes about a minute. An always-on plan costs money |
| Database | Neon | Your existing one |
| Images | GitHub Container Registry (GHCR) | Free for a public repository |

## 1. Run everything on your computer with Docker

*(Docker = app aur uska saara saamaan ek dibbe (image) mein. Dibba har computer par ek jaisa chalta hai.)*

1. Install Docker Desktop: https://www.docker.com/products/docker-desktop/ (pick Apple silicon or Intel: Apple menu > About This Mac), or `brew install --cask docker`. Open it once and wait until it says it is running.
2. Stop your normal backend: Docker also uses port 8000.
3. From the project root:
   ```bash
   cp .env.docker.example .env.docker     # then put your Gemini and Groq keys in it
   docker compose up --build
   ```
4. Open http://localhost:8080. This uses its own local database, never Neon.
5. Stop: `docker compose down`. Add `-v` to delete that local database too.

Unit tests inside the container: `docker build --target test -t cai-backend-test backend && docker run --rm cai-backend-test`

## 2. What happens on GitHub

| When | What runs |
|---|---|
| Push to any branch except `main`, and every pull request | **CI**: backend unit and integration tests, migrations on real PostgreSQL, frontend tests and build, Docker build plus the whole app started with compose, a vulnerability report (never blocks) |
| Pull request into `main`, or by hand | Also the **browser tests** (slow; they do not block yet, because they have only been proven on a Mac) |
| Push to `main` | **CD**: the CI above, then images on GHCR tagged with the commit, then it **waits for your approval**, then Render runs exactly that image |

*(CI = har badlav par apne aap test. CD = pass hua version, tumhari manzoori ke baad, live.)*

## 3. First deploy, in this order

**Before the merge**
1. GitHub > Settings > Environments > New environment `production`. Tick **Required reviewers**, add yourself, save. Without this, CD does not wait for you.
2. Vercel: import the repository.
   - Root Directory `frontend`, Framework Vite, Build Command `npm run build`, Output Directory `dist`, Install Command `npm ci`
   - Production Branch `main` (Settings > Git)
   - Environment variables: `VITE_API_URL` = this project's own Vercel address, no slash at the end; `VITE_GOOGLE_CLIENT_ID` only if you use Google sign-in
3. Neon: create a backup branch. Then, from the project root, bring the database up to date:
   ```bash
   .venv/bin/alembic -c backend/alembic.ini current        # shows which database and which version
   .venv/bin/alembic -c backend/alembic.ini upgrade head
   ```

**The merge**

4. Push `dev`, open a pull request into `main`, wait for green checks, merge.
5. Actions > CD: when it waits at **deploy**, approve it. This first time it only marks the image as `latest`, because Render does not exist yet.
6. GitHub > your profile > Packages > `conversational-ai-backend` > Package settings > Change visibility > **Public**, so Render can read it. It holds code that is already public, and no secrets.

**Render**

7. New > Blueprint > this repository (it reads `render.yaml`). Type the values it asks for (section 6).
8. Open `https://<your service>.onrender.com/health`. Expect `"status":"online"`.
9. Service > Settings > **Deploy Hook**: copy the address. GitHub > Settings > Environments > `production` > Add secret `RENDER_DEPLOY_HOOK_URL`. Anyone who has this address can start a deploy, so treat it like a password.

**Join the two**

10. In `frontend/vercel.json` replace `https://put-your-render-address-here.invalid` with your Render address. Commit, merge. Until you do this, the website cannot reach the API.
11. Check on the live site: sign up, reload (still signed in?), send a message (does the text arrive piece by piece?), upload a document.

*(Website `/api` ko apne hi address se Render tak bhejti hai. Isse login cookie ek hi site ki rehti hai aur browser use rokta nahi.)*

## 4. Every deploy after that

1. If there is a new file in `backend/migrations/versions`: Neon backup branch, then `alembic upgrade head`.
2. Merge into `main`, wait for the tests and the images, approve.
3. Look at Render's dashboard: the new version must be live. CD only starts the deploy, it does not wait for it.

If you forget the migration, the new server refuses to start and names the command. Render keeps the old version running.
Vercel publishes the website right after the merge, before you approve the API. If the website needs a new API route, approve without delay.

## 5. Rollback

*(Rollback = pichhle version par wapas.)*

- **API:** Actions > CD > Run workflow, give the full commit SHA of the older version, approve. The old image is still on GHCR, so nothing is built again.
- **Website:** Vercel > Deployments > the older one > Promote to Production (or Instant Rollback).
- **Database:** code can go back alone only if the older code knows the current schema: the server checks this and refuses otherwise. Then use `alembic downgrade`, or the Neon backup branch. Restoring the branch loses everything written after it was made.

## 6. All settings, names only

| Where | Name | Note |
|---|---|---|
| GitHub, environment `production` | `RENDER_DEPLOY_HOOK_URL` | secret |
| GitHub, Actions variable (optional) | `VITE_API_URL` | only for the frontend image on GHCR; Vercel does not use that image |
| Render, asked when created | `DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `RESEND_API_KEY` | secret |
| Render, asked when created | `EMAIL_FROM`, `GOOGLE_CLIENT_ID`, `CORS_ORIGINS`, `FRONTEND_URL` | the last two are the Vercel address |
| Render, set by `render.yaml` | `JWT_SECRET_KEY` (Render makes it), `DEBUG`, `EMAIL_BACKEND`, `COOKIE_SAMESITE`, `FORWARDED_ALLOW_IPS` | nothing to do |
| Vercel | `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID` | not secret: visitors can read them |

With `EMAIL_BACKEND=resend`, new accounts must confirm their email. Resend mails strangers only from a domain you verified there. Without one, set `REQUIRE_EMAIL_VERIFICATION=false` in Render, or nobody else can sign up. For Google sign-in, also add the Vercel address to the allowed origins in Google Cloud.

## 7. Known limits

- The Docker files were written on a Mac without Docker. The **docker** job in CI is their first real run: trust them once it is green.
- `FORWARDED_ALLOW_IPS=*` lets the server see each visitor's own address behind the proxies. But someone who calls the Render address directly can send a false one and so get around the per-address limits, including the lock after five wrong passwords.
- One server only: rate limits live in its memory and reset when it sleeps or restarts.
- A document that is being indexed when the server stops is marked failed; **Retry** finishes it if its text was already saved.

## 8. Updating packages

Upgrade in `.venv`, run `scripts/test.sh all`, then put the versions from `.venv/bin/pip freeze` into `backend/requirements.lock` (without the test tools). CI installs from that file and `pip check` in the Docker build stops a mismatch.
