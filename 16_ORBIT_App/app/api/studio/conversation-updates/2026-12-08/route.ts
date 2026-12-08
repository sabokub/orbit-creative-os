import { NextResponse } from "next/server";
import { applyLaunchChecklist20261208, getLaunchChecklist20261208Status } from "@/lib/applyLaunchChecklist20261208";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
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
