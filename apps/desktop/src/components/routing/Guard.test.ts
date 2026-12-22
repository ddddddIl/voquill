import type { User } from "@voquill/types";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE, type AppState } from "../../state/app.state";
import { INITIAL_LOCAL_STATE } from "../../state/local.state";
import { LOCAL_USER_ID } from "../../utils/user.utils";
import { Guard, type Node } from "./Guard";

const mocks = vi.hoisted(() => ({
  state: null as unknown as AppState,
  isEnterpriseFlavor: false,
}));

vi.mock("../../store", () => ({
  useAppStore: (selector: (state: AppState) => unknown) =>
    selector(mocks.state),
}));

vi.mock(import("../../utils/env.utils"), async (importOriginal) => ({
  ...(await importOriginal()),
  isEnterpriseFlavor: () => mocks.isEnterpriseFlavor,
}));

vi.mock("./Redirectors", async () => {
  const { createElement } = await import("react");
  return {
    Redirect: ({ to }: { to: string }) => createElement("span", null, to),
  };
});

const buildState = ({
  pureMode,
  loggedIn,
  onboarded = true,
}: {
  pureMode: boolean;
  loggedIn: boolean;
  onboarded?: boolean;
}): AppState => ({
  ...structuredClone(INITIAL_APP_STATE),
  auth: loggedIn
    ? { uid: "cloud-user", email: null, displayName: null, providers: [] }
    : null,
  local: { ...structuredClone(INITIAL_LOCAL_STATE), pureModeEnabled: pureMode },
  userById: {
    [LOCAL_USER_ID]: {
      id: LOCAL_USER_ID,
      onboarded,
    } as User,
  },
});

const render = (node: Node) =>
  renderToStaticMarkup(
    createElement(Guard, {
      node,
      children: createElement("span", null, "content"),
    }),
  );

beforeEach(() => {
  mocks.state = buildState({ pureMode: false, loggedIn: false });
  mocks.isEnterpriseFlavor = false;
});

describe("Guard pure mode routing", () => {
  it("never redirects enterprise users into routing while pure mode is on", () => {
    mocks.isEnterpriseFlavor = true;
    mocks.state = buildState({ pureMode: true, loggedIn: true });

    expect(render("welcome")).toBe(
      renderToStaticMarkup(createElement("span", null, "/dashboard")),
    );
    expect(render("onboarding")).toBe(
      renderToStaticMarkup(createElement("span", null, "/dashboard")),
    );
    expect(render("dashboard")).toBe(
      renderToStaticMarkup(createElement("span", null, "content")),
    );
  });

  it("redirects the routing node to the dashboard in pure mode", () => {
    mocks.isEnterpriseFlavor = true;
    mocks.state = buildState({ pureMode: true, loggedIn: true });

    expect(render("routing")).toContain("/dashboard");
    expect(render("routing")).not.toContain("/routing");
  });

  it("sends signed-out users on the routing node to the dashboard in pure mode", () => {
    mocks.isEnterpriseFlavor = true;
    mocks.state = buildState({ pureMode: true, loggedIn: false });

    expect(render("routing")).toContain("/dashboard");
  });

  it("keeps routing enterprise users outside pure mode", () => {
    mocks.isEnterpriseFlavor = true;
    mocks.state = buildState({ pureMode: false, loggedIn: true });

    expect(render("welcome")).toContain("/routing");
    expect(render("routing")).toContain("content");
  });
});
