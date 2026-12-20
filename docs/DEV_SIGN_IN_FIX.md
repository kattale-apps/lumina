# Fixing sign-in on the dev site (Convex Auth keys)

Use this when nobody can sign in on the dev site and the Convex **dev** logs show:

```
auth:store   Uncaught TypeError: "pkcs8" must be PKCS#8 formatted string
auth:signIn  Uncaught Error: Uncaught TypeError ...
```

## What it means

The password was accepted. The error comes afterwards, when the backend signs the session token
with the private key stored in the `JWT_PRIVATE_KEY` environment variable on the Convex deployment.
That value is missing or damaged. Usually it was pasted by hand with quote marks around it, or it
was cut off.

The sign-in page cannot tell this apart from a wrong password, so it says
"That password is not right for this account". Do **not** reset the password; fix the key.

Only the **dev** deployment is affected. Production has its own keys. Leave them alone.

## The fix (from a computer, about 5 minutes)

You need Node.js and npm installed, and a Convex login with access to the `lumina` project.

1. Open the repository on your computer and update it:

   ```bash
   git pull
   npm install
   ```

2. Connect to the **dev** deployment:

   ```bash
   npx convex dev
   ```

   Log in if asked. Choose the existing `lumina` project and its **dev** deployment
   (`valuable-malamute-253`, team `kattaleglobal`). Do not create a new project.
   Once it says the functions are ready, stop it with `Ctrl+C`.

   This writes `.env.local` on your computer. It is ignored by git; never commit it.

3. Generate fresh sign-in keys on that deployment:

   ```bash
   npx @convex-dev/auth
   ```

   - When it asks for the **site URL**, enter the address you open the dev site on
     (the dev branch's Vercel address), with no slash at the end.
   - If it asks about `convex/auth.config.ts`, **keep** the existing file.
   - If it asks whether to replace the existing `JWT_PRIVATE_KEY` and `JWKS`, say **yes**.

   It sets `JWT_PRIVATE_KEY`, `JWKS` and `SITE_URL` on the dev deployment for you.

4. Sign in on the dev site again. Anyone already signed in there will be signed out once and must
   sign in again; that is expected.

## Rules for the keys

- Never type or paste `JWT_PRIVATE_KEY` or `JWKS` by hand in the dashboard; that is how they get
  damaged. Let `npx @convex-dev/auth` set them.
- Never put them in chat, email, a commit, or a `.env` file in the repository.
- Never run `npx @convex-dev/auth --prod` for this. That would replace the production keys and sign
  everyone out of the live app.
- Convex Auth does not use `AUTH_SECRET`; do not add one.

## Testing switches for the dev deployment

While you are there, set these in the Convex dashboard under the **dev** deployment →
**Settings → Environment Variables**. These are plain values and are safe to type by hand:

| Variable | Value | What it does |
|---|---|---|
| `STOCK_FINANCE_DEV_TOOLS` | `1` | Turns on the "Settle delivered units now" test button on the Stock Finance admin page. |
| `OTP_LOG_CODES` | `true` | Writes sign-in, reset and withdrawal codes to the Convex logs, so you can test without email or SMS set up. |

Never set either of them on the production deployment.

## Checking it worked

1. Convex dashboard → **dev** deployment → **Logs**.
2. Sign in on the dev site.
3. `auth:signIn` and `auth:store` should show no red errors. If a red error remains, copy that one
   line (no passwords, keys or codes) and send it to whoever is fixing it.
