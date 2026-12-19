import { NextApiRequest, NextApiResponse } from "next";
import { fetchUserById, getSupabaseClient } from "@/lib/ModuleGlobal/supabase";
import { fetchRolePermission } from "@/lib/ModuleGlobal/supabase";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { method } = req;
  const { userId } = req.query;
  const requiredService = typeof req.query.service === "string" ? req.query.service : undefined;

  if (method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!userId || typeof userId !== "string") {
    return res.status(400).json({ error: "User ID is required" });
  }

  if (req.query.service !== undefined && !requiredService) {
    return res.status(400).json({ error: "Service must be a single value" });
  }

  try {
    // Fetch user from Supabase
    let user = await fetchUserById(userId);
    if (!user) {
      const { data, error } = await getSupabaseClient()
        .from("users")
        .select("*")
        .eq("ReferenceID", userId)
        .maybeSingle();
      if (error) throw error;
      user = data;
    }
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Check if user is Resigned or Terminated - deny access
    if (["Resigned", "Terminated"].includes(user.Status)) {
      return res.status(403).json({ 
        error: `Access denied. Account is ${user.Status}.`,
        status: user.Status,
        forceLogout: true
      });
    }

    const userDept = String(user.Department || user.department || "").trim().toUpperCase();
    const primaryRole = String(user.engiconnect_role || user.Role || user.role || "GUEST").trim().toUpperCase();
    const position = String(user.Position || user.position || "").trim().toUpperCase();
    const permissionRole = requiredService &&
      (userDept === "SALES" || userDept === "ADMIN") &&
      position &&
      !position.includes("MEMBER")
        ? position
        : primaryRole;
    const userRole = permissionRole;

    if (requiredService !== "dialux" && (userDept === "IT" || userDept === "PROCUREMENT")) {
      return res.status(200).json({
        hasAccess: true,
        isDashboardAllowed: true,
        permissions: null,
        bypass: true,
      });
    }

    const docId = `${userDept}_${userRole}`;
    const rolePermission = await fetchRolePermission(docId);

    if (requiredService === "dialux") {
      let services: Record<string, unknown> = {};
      const rawServices = rolePermission?.services;
      if (typeof rawServices === "string") {
        try {
          const parsed: unknown = JSON.parse(rawServices);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            services = parsed as Record<string, unknown>;
          }
        } catch {
          services = {};
        }
      } else if (rawServices && typeof rawServices === "object" && !Array.isArray(rawServices)) {
        services = rawServices as Record<string, unknown>;
      }

      const hasAccess = services.dialux === true;
      return res.status(200).json({
        hasAccess,
        isDashboardAllowed: rolePermission?.is_dashboard_allowed !== false,
        permissions: rolePermission,
        services,
        bypass: false,
      });
    }

    // Check role_permissions
    if (rolePermission) {
      // Parse services if it's a string
      let services = rolePermission.services;
      if (typeof services === 'string') {
        try {
          services = JSON.parse(services);
        } catch {
          services = {};
        }
      }
      
      return res.status(200).json({
        hasAccess: requiredService ? services?.[requiredService] === true : true,
        isDashboardAllowed: rolePermission.is_dashboard_allowed !== false,
        permissions: rolePermission,
        services: services || {},
        bypass: false,
      });
    }

    // If no role permission found, check if role is GUEST
    if (userRole === "GUEST") {
      return res.status(200).json({
        hasAccess: !requiredService,
        isDashboardAllowed: false,
        permissions: null,
        services: {},
        bypass: false,
      });
    }

    // Default: allow access if no explicit permission found
    return res.status(200).json({
      hasAccess: requiredService ? false : true,
      isDashboardAllowed: true,
      permissions: null,
      services: {},
      bypass: false,
    });
  } catch (error) {
    console.error("Check permissions error:", error);
    return res.status(500).json({ error: "Failed to check permissions" });
  }
}
