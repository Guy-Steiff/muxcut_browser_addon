const CONSENT_KEY = "muxcut:privacyConsent:v1";

export const PRIVACY_POLICY_URL =
  "https://megacut-web.onrender.com/privacy";

const CONSENT_MESSAGE = [
  "Before submitting, MuxCut will send the video URL, video duration,",
  "segment timestamps, categories, and the submitter label to",
  "https://megacut-web.onrender.com.",
  "",
  "The MuxCut service may store this data and use publicly available",
  "oEmbed information to create or update a video record.",
  "",
  `Privacy policy: ${PRIVACY_POLICY_URL}`,
  "",
  "Do you consent to this data transmission?"
].join("\n");

export async function hasPrivacyConsent(): Promise<boolean> {
  const stored = await chrome.storage.local.get(CONSENT_KEY);
  return stored[CONSENT_KEY] === true;
}

export async function recordPrivacyConsent(): Promise<void> {
  await chrome.storage.local.set({ [CONSENT_KEY]: true });
}

export async function ensurePrivacyConsent(): Promise<boolean> {
  if (await hasPrivacyConsent()) return true;

  const accepted = window.confirm(CONSENT_MESSAGE);
  if (!accepted) return false;

  await recordPrivacyConsent();
  return true;
}
