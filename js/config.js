/**
 * OJT Platform Configuration
 * Edit defaults here OR configure live inside Admin -> Drive & Settings.
 */
export const DEFAULT_CONFIG = {
  appName: "Aaramb OJT",
  orgName: "Navjeevan Lok Vikas Sanstha",
  targetHours: 120,
  adminPin: "2026",
  // Live Google Apps Script Web App URL (Google Sheets + Google Drive OJT_Work_Proofs storage)
  gasWebAppUrl: "https://script.google.com/macros/s/AKfycby958aUthky4EKASlefPe4J7xdFpkaNedH7EztYTLEQ1LsRJyY8MneRqZfbRQJYYT2eaQ/exec",
  // Real OJT Registration Google Form URL
  registrationFormUrl: "https://forms.gle/81QvCDd9vnLDGFPu9",
  // Proof image compression settings (keeps uploads < 150KB for instant speed)
  maxImageWidth: 1024,
  imageQuality: 0.72
};

const CONFIG_KEY = "ojt_app_config_v3";

export function hasValidFormUrl(url) {
  return Boolean(url && /^https?:\/\//i.test(url.trim()) && !/REPLACE_WITH/i.test(url));
}

export function getConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}");
    const merged = { ...DEFAULT_CONFIG, ...saved };
    if (!merged.adminPin || merged.adminPin === "1234") {
      merged.adminPin = DEFAULT_CONFIG.adminPin;
    }
    if (/REPLACE_WITH/i.test(merged.registrationFormUrl || "")) {
      merged.registrationFormUrl = "";
    }
    return merged;
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(partial) {
  const next = { ...getConfig(), ...partial };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  return next;
}

/**
 * Extracts a Google Drive file ID from any common Drive sharing/view/thumbnail URL.
 */
export function extractDriveFileId(url) {
  if (!url || typeof url !== "string") return "";
  const m1 = url.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
  if (m1) return m1[1];
  const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (m2) return m2[1];
  return "";
}

export function isDriveUrl(url) {
  return Boolean(url && /drive\.google\.com/i.test(url) && extractDriveFileId(url));
}

export function getDriveThumbnailUrl(url, size = 1200) {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w${size}` : url;
}

export function getDriveViewUrl(url) {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/file/d/${id}/view` : url;
}
