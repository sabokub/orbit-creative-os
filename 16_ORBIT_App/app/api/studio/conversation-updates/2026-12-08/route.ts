import { NextRequest, NextResponse } from "next/server";
import { applyLaunchChecklist20261208, getLaunchChecklist20261208Status } from "@/lib/applyLaunchChecklist20261208";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    // One-time operator application to verify Redis without a metered browser agent.
    if (request.nextUrl.searchParams.get("run") === "apply-checklist-20261208") {
      return NextResponse.json(await applyLaunchChecklist20261208());
    }
    return NextResponse.json(await getLaunchChecklist20261208Status());
  } catch {
    return NextResponse.json({ error: "État de la checklist indisponible" }, { status: 503 });
  }
}

export async function POST() {
  try {
    return NextResponse.json(await applyLaunchChecklist20261208());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Intégration impossible" }, { status: 500 });
  }
}
