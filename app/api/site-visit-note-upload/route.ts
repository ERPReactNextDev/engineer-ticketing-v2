import { NextRequest, NextResponse } from "next/server";
import cloudinary from "@/lib/cloudinary";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const uploadType = formData.get("uploadType");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Select a PDF to upload." }, { status: 400 });
    }
    if (uploadType !== null && uploadType !== "result" && uploadType !== "product-certificate-engineering") {
      return NextResponse.json({ error: "The PDF upload type is invalid." }, { status: 400 });
    }
    if (
      file.size === 0 ||
      file.size > MAX_FILE_SIZE ||
      !file.name.toLowerCase().endsWith(".pdf") ||
      (file.type && file.type !== "application/pdf" && file.type !== "application/octet-stream")
    ) {
      return NextResponse.json({ error: "Attach a PDF no larger than 10 MB." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return NextResponse.json({ error: "The selected file is not a valid PDF." }, { status: 400 });
    }

    const result = await cloudinary.uploader.upload(
      `data:application/pdf;base64,${buffer.toString("base64")}`,
      {
        folder: uploadType === "result"
          ? "site-visits/visit-results"
          : uploadType === "product-certificate-engineering"
            ? "product-certificate/engineering"
            : "site-visits/additional-notes",
        resource_type: "raw",
        use_filename: true,
        unique_filename: true,
        overwrite: false,
      },
    );

    return NextResponse.json({ name: file.name, url: result.secure_url });
  } catch (error) {
    console.error("Site Visit note PDF upload failed:", error);
    return NextResponse.json({ error: "Could not upload the PDF. Please try again." }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";
