import { NextResponse } from "next/server";
import { applyStudioState20261129, getStudioState20261129Status } from "@/lib/applyStudioState20261129";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    return NextResponse.json(await getStudioState20261129Status());
  } catch {
    return NextResponse.json({ error: "État de synchronisation indisponible" }, { status: 503 });
  }
}

export async function POST() {
  try {
    return NextResponse.json(await applyStudioState20261129());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Actualisation impossible" }, { status: 500 });
  }
}
