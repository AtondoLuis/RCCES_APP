import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { canUseApp, canAccessPath, canViewCommission } from "@/lib/permissions";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data } = await supabase.auth.getUser();
  const isLogin = request.nextUrl.pathname.startsWith("/login");
  const isCallback = request.nextUrl.pathname === "/auth/callback";
  const isInvitationFlow = request.nextUrl.pathname === "/aceptar-invitacion" || request.nextUrl.pathname === "/api/auth/accept-invitation";
  const isInternal = !isCallback && !isLogin && !isInvitationFlow && !request.nextUrl.pathname.startsWith("/_next") && request.nextUrl.pathname !== "/favicon.ico";
  if (isInternal && !data.user) {
    if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Inicia sesion para continuar." }, { status: 401 });
    const login = new URL("/login", request.url);
    const notice = request.nextUrl.searchParams.get("aviso");
    if (request.nextUrl.pathname === "/portal" && notice && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(notice)) login.searchParams.set("aviso", notice);
    return NextResponse.redirect(login);
  }
  if (data.user && !isCallback && !isInvitationFlow) {
    const { data: profile, error } = await supabase.from("profiles").select("role,active,parish_id").eq("id", data.user.id).maybeSingle();
    if (error) return new NextResponse("No se pudo verificar el acceso. Revisa la migracion de usuarios.", { status: 503 });
    if (!canUseApp(profile)) {
      if (isLogin) return response;
      if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Tu acceso esta desactivado o no tienes perfil." }, { status: 403 });
      return NextResponse.redirect(new URL("/login?acceso=desactivado", request.url));
    }
    const path = request.nextUrl.pathname;
    const permissionForPath = path === "/portal" ? "portal.view"
      : path === "/admin/usuarios/permisos" ? "users.manage_permissions"
      : path === "/admin/avisos" ? "notices.manage"
      : path.startsWith("/tesoreria") || path.startsWith("/aportaciones") || path.startsWith("/admin/tesoreria") ? "treasury.view"
      : path.startsWith("/asistencias") ? "attendance.manage"
      : path.startsWith("/comisiones/") && (path.endsWith("/nueva") || path.endsWith("/editar")) ? "commissions.manage"
      : profile!.role === "SERVIDOR" && path.startsWith("/comisiones") ? "commissions.view_own"
      : null;
    const [pathPermission, commissionManager] = await Promise.all([
      permissionForPath ? supabase.rpc("has_app_permission", { p_permission: permissionForPath }) : Promise.resolve({ data: true, error: null }),
      path.startsWith("/comisiones") ? supabase.rpc("has_app_permission", { p_permission: "commissions.manage" }) : Promise.resolve({ data: false, error: null }),
    ]);
    if (path === "/agenda") {
      const access = await Promise.all(["portal.view", "notices.manage"].map((permission) => supabase.rpc("has_app_permission", { p_permission: permission })));
      if (access.some((result) => result.error)) return new NextResponse("No se pudo verificar el acceso a la agenda.", { status: 503 });
      if (!access.some((result) => result.data === true)) return new NextResponse("Acceso denegado.", { status: 403 });
    }
    const attendanceViewer = path.startsWith("/asistencias") ? await supabase.rpc("has_app_permission", { p_permission: "attendance.view_all" }) : { data: false, error: null };
    if (pathPermission.error || commissionManager.error || attendanceViewer.error) return new NextResponse("No se pudieron verificar los permisos. Revisa las migraciones.", { status: 503 });
    const customPathAllowed = pathPermission.data || (path.startsWith("/asistencias") && attendanceViewer.data);
    if (!customPathAllowed || (!permissionForPath && !canAccessPath(profile!.role, path) && !(path.startsWith("/comisiones") && commissionManager.data))) {
      return new NextResponse("Acceso denegado.", { status: 403 });
    }
    if (path === "/tesoreria" || path === "/aportaciones") {
      return NextResponse.redirect(new URL("/admin/tesoreria", request.url));
    }
    if (path === "/" && profile!.role === "SERVIDOR") return NextResponse.redirect(new URL("/portal", request.url));
    const commissionId = request.nextUrl.pathname.match(/^\/comisiones\/([^/]+)/)?.[1];
    if (commissionId && commissionId !== "nueva") {
      const result = await supabase.from("masses").select("id,status").eq("id", commissionId).eq("parish_id", profile!.parish_id).maybeSingle();
      if (result.error) return new NextResponse("No se pudo verificar la comision.", { status: 503 });
      if (!result.data || !canViewCommission(profile!.role, result.data.status)) return new NextResponse("Acceso denegado.", { status: 403 });
    }
    if (isLogin) {
      const notice = request.nextUrl.searchParams.get("aviso");
      const target = new URL(notice && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(notice)
        ? "/portal" : profile!.role === "SERVIDOR" ? "/portal" : "/comisiones", request.url);
      if (target.pathname === "/portal" && notice && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(notice)) target.searchParams.set("aviso", notice);
      return NextResponse.redirect(target);
    }
  }
  return response;
}
