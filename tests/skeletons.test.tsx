// Per-page skeletons: each mirrors its page (not one fixed style), carries no
// fixed/fake data text, and route loading.tsx files render the same shape.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { AccountSkeleton, AdminLayoutsSkeleton, AdminUsersSkeleton, DashboardSkeleton, LocateSkeleton, LoginSkeleton } from "@/components/ui";
import DashboardLoading from "@/app/loading";
import AdminLoading from "@/app/admin/loading";
import UsersLoading from "@/app/admin/users/loading";
import AccountLoading from "@/app/account/loading";
import LoginLoading from "@/app/login/loading";
import LocateLoading from "@/app/locate/[layout]/loading";

afterEach(cleanup);
const cases = [
  ["dashboard", DashboardSkeleton, [".stats", ".toolbar", ".list.cards .item", ".pagehead"]],
  ["admin-layouts", AdminLayoutsSkeleton, [".tabs", ".dropzone", ".list .item .actions"]],
  ["admin-users", AdminUsersSkeleton, [".tabs", ".card.form .row", ".list.cards .person", ".statusline"]],
  ["account", AccountSkeleton, ["main.narrow", ".person", ".card.form"]],
  ["login", LoginSkeleton, ["main.auth", ".authcard", ".authbrand"]],
  ["locate", LocateSkeleton, ["main.mapfirst", ".locate-stage .plan .skel-map", ".hero .guidance-main", ".heroactions"]],
] as const;

describe("per-page skeletons", () => {
  for (const [name, Comp, selectors] of cases) {
    it(`${name} skeleton matches its page shape with no fixed data text`, () => {
      const { container } = render(<Comp />);
      const root = container.querySelector(`[data-skeleton="${name}"]`);
      expect(root).not.toBeNull();
      expect(root?.getAttribute("aria-busy")).toBe("true");
      for (const sel of selectors) expect(container.querySelector(sel), sel).not.toBeNull();
      expect(container.querySelectorAll(".skel").length).toBeGreaterThan(6);
      // No fixed headings/labels pretending data already loaded.
      expect(container.textContent?.trim()).toBe("");
    });
  }
  it("route loading files render the matching skeleton immediately", () => {
    for (const [Comp, name] of [[DashboardLoading,"dashboard"],[AdminLoading,"admin-layouts"],[UsersLoading,"admin-users"],[AccountLoading,"account"],[LoginLoading,"login"],[LocateLoading,"locate"]] as const) {
      const { container } = render(<Comp />);
      expect(container.querySelector(`[data-skeleton="${name}"]`)).not.toBeNull();
      cleanup();
    }
  });
});
