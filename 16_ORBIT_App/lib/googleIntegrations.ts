import { createSign } from "crypto";
import type { IntegrationSyncState } from "./types";

/**
 * Google Drive & Google Calendar sync checks (issue #9).
 *
 * Auth: one Google service account, no new dependency. A signed JWT
 * (RS256, node:crypto) is exchanged for a short-lived read-only access token.
 * The service account only sees what is explicitly shared with its email:
 *  - the Drive folder ORBIT_DRIVE_FOLDER_ID (share as "Lecteur"),
 *  - the calendar ORBIT_CALENDAR_ID (share as "Voir tous les détails").
 *
 * Statuses stay honest: missing configuration → not_connected, any failed
 * call → error with the reason. Never "connected" without a real answer.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
].join(" ");

export interface GoogleServiceAccount {
  email: string;
  privateKey: string;
}

type Env = Record<string, string | undefined>;

export function readServiceAccount(env: Env = process.env): GoogleServiceAccount | null {
  const email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  // Vercel stores multi-line values fine, but a pasted key often keeps literal "\n".
  const privateKey = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!email || !privateKey) return null;
  return { email, privateKey };
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function buildServiceAccountJwt(account: GoogleServiceAccount, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({ iss: account.email, scope: SCOPES, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(account.privateKey))}`;
}

async function getAccessToken(account: GoogleServiceAccount, fetchImpl: typeof fetch): Promise<string> {
  let assertion: string;
  try {
    assertion = buildServiceAccountJwt(account);
  } catch {
    throw new Error("Clé privée Google illisible (vérifie GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)");
  }
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Authentification Google refusée (${res.status})`);
  const payload = (await res.json()) as { access_token?: string };
  if (!payload.access_token) throw new Error("Authentification Google : aucun jeton reçu");
  return payload.access_token;
}

function accessError(service: string, status: number): Error {
  if (status === 404 || status === 403) {
    return new Error(`${service} : accès refusé (${status}). Partage-le avec l'adresse du compte de service.`);
  }
  return new Error(`${service} : erreur ${status}`);
}

export async function syncDrive(now: string, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<IntegrationSyncState> {
  const base = { id: "drive" as const, label: "Google Drive" };
  const account = readServiceAccount(env);
  const folderId = env.ORBIT_DRIVE_FOLDER_ID?.trim();
  if (!account || !folderId) {
    return { ...base, status: "not_connected", detail: "Compte de service Google ou dossier Drive non configuré" };
  }
  try {
    const token = await getAccessToken(account, fetchImpl);
    const headers = { Authorization: `Bearer ${token}` };
    const folderRes = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=name,mimeType&supportsAllDrives=true`,
      { headers, cache: "no-store" }
    );
    if (!folderRes.ok) throw accessError("Drive", folderRes.status);
    const folder = (await folderRes.json()) as { name?: string };
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const listRes = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=100&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      { headers, cache: "no-store" }
    );
    if (!listRes.ok) throw accessError("Drive", listRes.status);
    const list = (await listRes.json()) as { files?: unknown[] };
    const count = list.files?.length ?? 0;
    return {
      ...base,
      status: "connected",
      lastSyncedAt: now,
      detail: `${folder.name || "Dossier"} · ${count >= 100 ? "100+" : count} élément${count > 1 ? "s" : ""}`,
    };
  } catch (err) {
    return { ...base, status: "error", lastSyncedAt: now, detail: (err as Error).message };
  }
}

export async function syncCalendar(now: string, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<IntegrationSyncState> {
  const base = { id: "calendar" as const, label: "Google Calendar" };
  const account = readServiceAccount(env);
  const calendarId = env.ORBIT_CALENDAR_ID?.trim();
  if (!account || !calendarId) {
    return { ...base, status: "not_connected", detail: "Compte de service Google ou calendrier non configuré" };
  }
  try {
    const token = await getAccessToken(account, fetchImpl);
    const params = new URLSearchParams({
      timeMin: now,
      maxResults: "1",
      singleEvents: "true",
      orderBy: "startTime",
    });
    const res = await fetchImpl(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    if (!res.ok) throw accessError("Calendar", res.status);
    const payload = (await res.json()) as {
      summary?: string;
      items?: Array<{ summary?: string; start?: { dateTime?: string; date?: string } }>;
    };
    const next = payload.items?.[0];
    const when = next?.start?.dateTime || next?.start?.date;
    const nextLabel = next
      ? `Prochain : ${next.summary || "Sans titre"}${when ? ` (${new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(when))})` : ""}`
      : "Aucun événement à venir";
    return { ...base, status: "connected", lastSyncedAt: now, detail: `${payload.summary || "Calendrier"} · ${nextLabel}` };
  } catch (err) {
    return { ...base, status: "error", lastSyncedAt: now, detail: (err as Error).message };
  }
}
