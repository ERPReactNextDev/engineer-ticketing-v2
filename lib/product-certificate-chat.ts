import { supabase } from "@/utils/supabase";

export function getProductCertificateSupabaseClient() {
  return supabase;
}

export function parseProductCertificateChatMessages(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Product Certificate messages contain invalid JSON.");
  }

  return Array.isArray(parsed) ? parsed : [];
}

export async function getProductCertificateChatMessages(id: string): Promise<unknown[]> {
  const { data, error } = await supabase
    .from("product_certificate_request")
    .select("messages")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    const err = new Error(error.message || "Failed to fetch Product Certificate messages");
    Object.assign(err, { code: error.code, details: error.details, hint: error.hint });
    throw err;
  }
  if (!data) throw new Error("Product Certificate Request was not found.");

  return parseProductCertificateChatMessages(data.messages);
}

export async function saveProductCertificateChatMessages(
  id: string,
  messages: unknown[],
): Promise<void> {
  const { data, error } = await supabase
    .from("product_certificate_request")
    .update({ messages, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    const err = new Error(error.message || "Failed to save Product Certificate messages");
    Object.assign(err, { code: error.code, details: error.details, hint: error.hint });
    throw err;
  }
  if (!data) throw new Error("Product Certificate Request was not found or cannot be updated.");
}
