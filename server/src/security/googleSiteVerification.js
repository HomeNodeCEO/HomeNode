// Google requires this exact public file on the API hostname. It proves site
// ownership only; it does not clear Safe Browsing warnings or bypass app auth.
export const GOOGLE_SITE_VERIFICATION_PATH = "/googled159952aa6b19707.html";
export const GOOGLE_SITE_VERIFICATION_CONTENT =
  "google-site-verification: googled159952aa6b19707.html";

export function mountGoogleSiteVerification(app) {
  if (typeof app?.get !== "function") {
    throw new TypeError("site_verification_app_required");
  }
  app.get(GOOGLE_SITE_VERIFICATION_PATH, (_req, res) => res
    .set("cache-control", "no-store")
    .type("text/plain")
    .send(GOOGLE_SITE_VERIFICATION_CONTENT));
}
