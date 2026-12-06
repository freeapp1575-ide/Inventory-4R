import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const gasUrl = process.env.GAS_API_URL;
  if (!gasUrl) {
    return NextResponse.json({
      status: "fallback",
      message: "GAS_API_URL belum diatur di Environment Variables Vercel. Menampilkan data lokal."
    });
  }

  try {
    const { searchParams } = new URL(request.url);
    const qs = searchParams.toString();
    const target = qs ? `${gasUrl}?${qs}` : gasUrl;

    const res = await fetch(target, {
      method: "GET",
      redirect: "follow",
      cache: "no-store"
    });
    const text = await res.text();
    try {
      return NextResponse.json(JSON.parse(text));
    } catch {
      return NextResponse.json(
        { status: "error", message: "Respons Apps Script bukan JSON. Pastikan akses Web App diatur ke 'Siapa saja' dan deployment terbaru aktif." },
        { status: 502 }
      );
    }
  } catch (err) {
    return NextResponse.json({ status: "error", message: err.message }, { status: 500 });
  }
}

export async function POST(request) {
  const gasUrl = process.env.GAS_API_URL;
  if (!gasUrl) {
    return NextResponse.json(
      { status: "fallback", message: "GAS_API_URL belum diatur di Vercel. Perubahan hanya tersimpan sementara di browser." },
      { status: 200 }
    );
  }

  try {
    const body = await request.json();
    const res = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "follow",
      cache: "no-store"
    });
    const text = await res.text();
    try {
      return NextResponse.json(JSON.parse(text));
    } catch {
      return NextResponse.json(
        { status: "error", message: "Respons POST Apps Script bukan JSON. Cek kembali deployment GAS Anda." },
        { status: 502 }
      );
    }
  } catch (err) {
    return NextResponse.json({ status: "error", message: err.message }, { status: 500 });
  }
}
