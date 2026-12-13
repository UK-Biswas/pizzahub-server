import "dotenv/config";

/**
 * Verifies that Google will accept the OAuth redirect URI that Better Auth
 * generates for a given origin.
 *
 * Usage:
 *   node scripts/check-google-oauth.js
 *   node scripts/check-google-oauth.js https://pizzahub-client-seven-liard.vercel.app
 *
 * Exit code 0 means Google accepted the redirect URI (it sent us to the
 * sign-in/consent flow). Exit code 1 means Google rejected it, usually with
 * `redirect_uri_mismatch`, so it must be registered in the Google Cloud Console.
 */

function decodeAuthError(location) {
  try {
    const raw = new URL(location).searchParams.get("authError");
    if (!raw) return "";
    return Buffer.from(raw, "base64url").toString("utf8");
  } catch {
    return "";
  }
}

async function probe(clientId, redirectUri) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: "oauth-check",
    prompt: "none",
  });

  const response = await fetch(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    { redirect: "manual" },
  );

  // Release the connection so Node can shut down cleanly.
  await response.body?.cancel().catch(() => {});

  const location = response.headers.get("location") ?? "";
  const authError = decodeAuthError(location);
  const rejected =
    response.status >= 400 ||
    location.includes("/signin/oauth/error") ||
    authError.includes("redirect_uri_mismatch");

  return { accepted: !rejected, status: response.status, authError };
}

async function main() {
  const baseUrl = (
    process.argv[2] ||
    process.env.BETTER_AUTH_URL ||
    process.env.CLIENT_URL ||
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/+$/, "");

  const clientId = process.env.GOOGLE_CLIENT_ID;

  if (!clientId) {
    console.error("GOOGLE_CLIENT_ID is not set. Add it to .env first.");
    process.exitCode = 1;
    return;
  }

  const redirectUri = `${baseUrl}/api/auth/callback/google`;

  console.log(`Client ID:    ${clientId}`);
  console.log(`Redirect URI: ${redirectUri}`);
  console.log("Contacting Google...\n");

  let result;
  try {
    result = await probe(clientId, redirectUri);
  } catch (error) {
    console.error(`Could not reach Google: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (result.accepted) {
    console.log("OK: Google accepted this redirect URI.");
    console.log(
      "OAuth sign-in should work from this origin once the client/server env vars match.",
    );
    return;
  }

  console.error("FAIL: Google rejected this redirect URI.");

  if (result.authError.includes("invalid_client")) {
    console.error(
      "Reason: invalid_client - GOOGLE_CLIENT_ID does not exist or belongs to a deleted project.\n",
    );
  } else {
    console.error("Reason: redirect_uri_mismatch\n");

    // A very common mistake: the site origin is registered, but the callback
    // path is not. Google matches the full redirect URI, not its origin.
    for (const origin of [baseUrl, `${baseUrl}/`]) {
      try {
        const originResult = await probe(clientId, origin);
        if (originResult.accepted) {
          console.error(
            `Found it: "${origin}" is registered, but an origin does not authorize its callback path.`,
          );
          console.error("Replace that URI with:\n");
          console.error(`  ${redirectUri}\n`);
          break;
        }
      } catch {
        // Ignore secondary probe failures; the main verdict still stands.
      }
    }

    console.error("Fix this in Google Cloud Console:");
    console.error("  1. APIs & Services -> Credentials");
    console.error("  2. Open the OAuth 2.0 Client ID shown above");
    console.error("  3. Confirm Application type is 'Web application'");
    console.error("  4. Under 'Authorized redirect URIs' add exactly:");
    console.error(`       ${redirectUri}`);
    console.error("  5. Save, wait a few minutes, then run this check again.\n");
  }

  process.exitCode = 1;
}

await main();
