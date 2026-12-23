import { generateKeyPairSync, createVerify } from "crypto";
import { describe, expect, it, vi } from "vitest";
import { buildServiceAccountJwt, readServiceAccount, syncCalendar, syncDrive } from "./googleIntegrations";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const NOW = "2026-12-23T10:00:00.000Z";

const ENV = {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "orbit@test.iam.gserviceaccount.com",
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: PEM.replace(/\n/g, "\\n"),
  ORBIT_DRIVE_FOLDER_ID: "folder123",
  ORBIT_CALENDAR_ID: "studio@group.calendar.google.com",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function fakeFetch(routes: Array<[string, Response]>) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    const hit = routes.find(([prefix]) => u.startsWith(prefix));
    if (!hit) throw new Error(`unexpected ${u}`);
    return hit[1].clone();
  }) as unknown as typeof fetch;
}

const TOKEN: [string, Response] = ["https://oauth2.googleapis.com/token", json({ access_token: "tok" })];

describe("readServiceAccount", () => {
  it("returns null when a variable is missing", () => {
    expect(readServiceAccount({ GOOGLE_SERVICE_ACCOUNT_EMAIL: "a@b" })).toBeNull();
  });
  it("restores literal \\n in the private key", () => {
    expect(readServiceAccount(ENV)?.privateKey).toBe(PEM.trim());
  });
});

describe("buildServiceAccountJwt", () => {
  it("produces a verifiable RS256 JWT with read-only scopes", () => {
    const jwt = buildServiceAccountJwt(readServiceAccount(ENV)!, 1000);
    const [h, c, sig] = jwt.split(".");
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${h}.${c}`);
    expect(verifier.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(claims).toMatchObject({ iss: ENV.GOOGLE_SERVICE_ACCOUNT_EMAIL, iat: 1000, exp: 4600 });
    expect(claims.scope).toContain("drive.readonly");
    expect(claims.scope).toContain("calendar.readonly");
  });
});

describe("syncDrive", () => {
  it("is not_connected without configuration and makes no call", async () => {
    const f = fakeFetch([]);
    const state = await syncDrive(NOW, {}, f);
    expect(state.status).toBe("not_connected");
    expect(f).not.toHaveBeenCalled();
  });

  it("is connected with folder name and item count", async () => {
    const f = fakeFetch([
      TOKEN,
      ["https://www.googleapis.com/drive/v3/files/folder123", json({ name: "24March Assets" })],
      ["https://www.googleapis.com/drive/v3/files?", json({ files: [{ id: "1" }, { id: "2" }] })],
    ]);
    const state = await syncDrive(NOW, ENV, f);
    expect(state).toMatchObject({ status: "connected", lastSyncedAt: NOW, detail: "24March Assets · 2 éléments" });
  });

  it("is error with a sharing hint when the folder is not shared", async () => {
    const f = fakeFetch([TOKEN, ["https://www.googleapis.com/drive/v3/files/folder123", json({}, 404)]]);
    const state = await syncDrive(NOW, ENV, f);
    expect(state.status).toBe("error");
    expect(state.detail).toContain("Partage-le");
  });

  it("is error when Google refuses authentication", async () => {
    const f = fakeFetch([["https://oauth2.googleapis.com/token", json({}, 401)]]);
    const state = await syncDrive(NOW, ENV, f);
    expect(state).toMatchObject({ status: "error", detail: "Authentification Google refusée (401)" });
  });

  it("is error on an unreadable private key", async () => {
    const f = fakeFetch([]);
    const state = await syncDrive(NOW, { ...ENV, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: "pas une clé" }, f);
    expect(state.status).toBe("error");
    expect(state.detail).toContain("Clé privée");
  });
});

describe("syncCalendar", () => {
  it("is not_connected without a calendar id", async () => {
    const state = await syncCalendar(NOW, { ...ENV, ORBIT_CALENDAR_ID: "" }, fakeFetch([]));
    expect(state.status).toBe("not_connected");
  });

  it("is connected and shows the next event", async () => {
    const f = fakeFetch([
      TOKEN,
      [
        "https://www.googleapis.com/calendar/v3/calendars/",
        json({ summary: "Lancement", items: [{ summary: "Ouverture des ventes", start: { date: "2027-01-12" } }] }),
      ],
    ]);
    const state = await syncCalendar(NOW, ENV, f);
    expect(state.status).toBe("connected");
    expect(state.detail).toContain("Lancement · Prochain : Ouverture des ventes");
  });

  it("is connected with no upcoming event", async () => {
    const f = fakeFetch([TOKEN, ["https://www.googleapis.com/calendar/v3/calendars/", json({ summary: "Lancement", items: [] })]]);
    expect((await syncCalendar(NOW, ENV, f)).detail).toBe("Lancement · Aucun événement à venir");
  });

  it("is error when the calendar is not shared", async () => {
    const f = fakeFetch([TOKEN, ["https://www.googleapis.com/calendar/v3/calendars/", json({}, 404)]]);
    const state = await syncCalendar(NOW, ENV, f);
    expect(state.status).toBe("error");
    expect(state.detail).toContain("Calendar : accès refusé");
  });
});
