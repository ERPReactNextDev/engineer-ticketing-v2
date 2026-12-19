import type { NextApiRequest, NextApiResponse } from "next";
import { supabase } from "@/utils/supabase";
import { parse } from "cookie";
import { dbCollab } from "@/lib/firebase";
import { doc, updateDoc, arrayUnion } from "firebase/firestore";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "PUT") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  const { spf_number } = req.body;
  if (!spf_number) {
    return res.status(400).json({ message: "spf_number is required" });
  }

  const cookies = req.headers.cookie ? parse(req.headers.cookie) : {};
  const sessionUserId = cookies.session;
  const userDeptFromCookie = cookies.department?.toUpperCase() || "";

  if (userDeptFromCookie !== "ENGINEERING" && userDeptFromCookie !== "IT") {
    return res.status(403).json({ message: "Only Engineering may reject revisions by TL" });
  }

  try {
    const { data: creationData, error: creationFetchError } = await supabase
      .from("spf_creation")
      .select("status, previous_status")
      .eq("spf_number", spf_number)
      .single();

    if (creationFetchError) throw creationFetchError;
    if ((creationData?.status || "").toUpperCase() !== "FOR REVISION BY TL") {
      return res.status(409).json({ message: "SPF is not pending revision approval by TL" });
    }

    const { data: latestRevision, error: revisionError } = await supabase
      .from("spf_request_revision_history")
      .select("*")
      .eq("spf_number", spf_number)
      .order("revision_number", { ascending: false })
      .limit(1)
      .single();

    if (revisionError || !latestRevision) {
      return res.status(404).json({ message: "Revision history not found" });
    }

    const nextRevisionNumber = (parseInt(latestRevision.revision_number) || 0) + 1;
    const {
      id,
      date_created,
      date_updated,
      spf_revision_approval_sales_status,
      spf_revision_approval_sales_date,
      revision_number,
      revision_result,
      revision_date,
      ...revisionData
    } = latestRevision;

    const { error: historyError } = await supabase
      .from("spf_request_revision_history")
      .insert({
        ...revisionData,
        date_created: new Date().toISOString(),
        date_updated: new Date().toISOString(),
        spf_revision_approval_sales_status: "Rejected",
        spf_revision_approval_sales_date: new Date().toISOString(),
        revision_number: nextRevisionNumber,
        revision_result: "Request Rejected By TL",
        revision_date: new Date().toISOString(),
      });

    if (historyError) throw historyError;

    const revertedStatus = creationData.previous_status || "Processing by PD";
    const { error: updateError } = await supabase
      .from("spf_creation")
      .update({
        status: revertedStatus,
        previous_status: null,
        date_updated: new Date().toISOString(),
      })
      .eq("spf_number", spf_number);

    if (updateError) throw updateError;

    try {
      const docRef = doc(dbCollab, "spf_creations", spf_number);
      await updateDoc(docRef, {
        messages: arrayUnion({
          id: `sys-${Date.now()}`,
          text: "REVISION REJECTED BY TL",
          senderId: "system",
          senderName: "System",
          role: "system",
          time: new Date().toISOString(),
          isSystem: true,
          seenBy: [sessionUserId],
        }),
      });
    } catch (firebaseError) {
      console.error("Failed to broadcast to collaboration hub:", firebaseError);
    }

    return res.status(200).json({ success: true, message: "Revision rejected by TL" });
  } catch (err: any) {
    console.error("Server error:", err);
    return res.status(500).json({ message: err.message || "Server error" });
  }
}
