import { describe, expect, it } from "vitest";
import { checkAccess, passwordFromAuthHeader, timingSafeEqual } from "../middleware";

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
const ENV = { ORBIT_ACCESS_PASSWORD: "s3cret:avec-deux-points", VERCEL: "1" };

describe("Orbit access guard", () => {
  it("challenges API and pages without credentials", () => {
    expect(checkAccess("/api/studio/items", null, ENV)).toBe("challenge");
    expect(checkAccess("/", null, ENV)).toBe("challenge");
  });

  it("allows the right password with any username", () => {
    expect(checkAccess("/api/studio/items", basic("sab", ENV.ORBIT_ACCESS_PASSWORD), ENV)).toBe("allow");
    expect(checkAccess("/launch", basic("", ENV.ORBIT_ACCESS_PASSWORD), ENV)).toBe("allow");
  });

  it("refuses a wrong password", () => {
    expect(checkAccess("/api/studio/items", basic("sab", "nope"), ENV)).toBe("challenge");
    expect(checkAccess("/api/studio/items", "Bearer x", ENV)).toBe("challenge");
    expect(checkAccess("/api/studio/items", "Basic !!!", ENV)).toBe("challenge");
  });

  it("fails closed on Vercel when no password is configured", () => {
    expect(checkAccess("/api/studio/items", null, { VERCEL: "1" })).toBe("unconfigured");
  });

  it("stays open in local dev without a password", () => {
    expect(checkAccess("/api/studio/items", null, {})).toBe("allow");
  });

  it("leaves the secret-protected ingestion endpoint to its own check", () => {
    expect(checkAccess("/api/integrations/claude-code/progress", null, ENV)).toBe("allow");
  });

  it("parses passwords containing ':'", () => {
    expect(passwordFromAuthHeader(basic("u", "a:b:c"))).toBe("a:b:c");
  });

  it("compares strings of different lengths safely", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});
