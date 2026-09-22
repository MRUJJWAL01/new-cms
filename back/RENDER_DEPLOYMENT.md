# Deploy the backend on Render

## Blueprint deployment

1. Push this project to your GitHub repository, including the root `render.yaml`, `back/package-lock.json`, `back/src`, and `back/neon`. Keep `.env` private.
2. In Render, select **New > Blueprint** and connect that repository.
3. Enter `DATABASE_URL` using your Neon connection string from your local `.env`.
4. Enter `CORS_ORIGIN` as your frontend origin, for example `https://your-app.vercel.app`, without a trailing slash. Multiple origins can be comma-separated.
5. Deploy the Blueprint. It generates separate JWT signing secrets automatically.
6. Verify `https://YOUR-SERVICE.onrender.com/ready` returns `{"success":true,"status":"ready"}`.

The Blueprint uses a free web service. Render provides `PORT`; the backend already reads it. No additional Render database is needed because storage is in Neon.

## Manual Web Service settings

If you prefer **New > Web Service**, connect your repository and use:

| Setting | Value |
| --- | --- |
| Language | Node |
| Root Directory | `back` |
| Build Command | `npm ci --omit=dev` |
| Start Command | `npm start` |
| Health Check Path | `/ready` |
| Node version environment variable | `NODE_VERSION=22` |

Add all environment variables listed in `render.yaml`. For manual creation, set two different long random values for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`; `generateValue` is a Blueprint feature.

If your Git repository contains the contents of `back` directly at its root, leave Root Directory empty and place `render.yaml` there with `rootDir` removed.

## Database migrations

The configured Neon database has already been migrated and seeded. Deployment should only start the API; do not run the demo seed during builds or startup. The seed is intentionally disabled in production.

For future schema updates, run `npm run db:migrate` from `back` against the deployment database before deploying dependent code. On a paid Render service, you can set **Pre-Deploy Command** to `npm run db:migrate`. Free services do not support pre-deploy commands. Keep migrations compatible with the running release.

## Frontend connection

Set the frontend API base URL to `https://YOUR-SERVICE.onrender.com/api/v1` and redeploy the frontend. Cookie refresh/login requests must use `credentials: 'include'` with fetch or `withCredentials: true` with Axios. The Blueprint enables secure cross-site cookies; browsers that block third-party cookies may require frontend and API custom domains under the same parent domain.

Render documentation: [Express deployment](https://render.com/docs/deploy-node-express-app), [Blueprint reference](https://render.com/docs/blueprint-spec), [deployment lifecycle](https://render.com/docs/deploys).

## Brevo email setup

Create a Brevo API key (not an SMTP key), activate transactional sending, and verify your sender in Brevo. Authenticate your sending domain following Brevo instructions.

In Render Environment set EMAIL_PROVIDER=brevo, BREVO_API_KEY, BREVO_SENDER_EMAIL (verified sender), BREVO_SENDER_NAME=Krishna Facility, and APP_URL=https://krishnafacility.in. Deploy the updated backend. Existing manual deployments need these variables added manually; local .env does not configure Render.

Both onboarding and password-reset emails use HTTPS. No template IDs or new packages are required. Provider acceptance logs a message ID; inspect Brevo transactional logs for actual delivery or rejection.

Requests time out after 15 seconds with no automatic retry or SMTP fallback. Check Brevo logs before retrying ambiguous failures. Managers resend generates a new temporary password and revokes sessions.

For local SMTP select EMAIL_PROVIDER=smtp. When provider is unset, a Brevo API key selects Brevo; otherwise SMTP is used. Never expose API keys in frontend settings.

Reference: https://developers.brevo.com/docs/send-a-transactional-email
