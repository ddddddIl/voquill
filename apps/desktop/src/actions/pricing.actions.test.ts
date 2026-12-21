import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import {
  loadPrices,
  openUpgradePlanDialog,
  selectUpgradePlan,
} from "./pricing.actions";

const mocks = vi.hoisted(() => ({
  getPricesWithRuntimeCaching: vi.fn(async () => ({ prices: {} })),
  setMode: vi.fn(),
}));

vi.mock("../utils/price.utils", () => ({
  getPricesWithRuntimeCaching: mocks.getPricesWithRuntimeCaching,
  PRICING_PLANS: ["community", "free", "pro_monthly", "pro_yearly"],
}));

vi.mock("./login.actions", () => ({
  setMode: mocks.setMode,
}));

const setPureMode = (enabled: boolean) => {
  setAppState({
    ...getAppState(),
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: enabled },
  });
};

describe("pricing actions in pure mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAppState(structuredClone(INITIAL_APP_STATE));
  });

  it("does not request prices or update state", async () => {
    setPureMode(true);
    const before = structuredClone(getAppState().pricing);

    await loadPrices();

    expect(mocks.getPricesWithRuntimeCaching).not.toHaveBeenCalled();
    expect(getAppState().pricing).toEqual(before);
    expect(getAppState().priceValueByKey).toEqual({});
  });

  it("does not open the upgrade dialog or change plan selection", () => {
    setPureMode(true);

    openUpgradePlanDialog();
    selectUpgradePlan("pro_monthly");

    const state = getAppState();
    expect(state.pricing.upgradePlanDialog).toBe(false);
    expect(state.pricing.upgradePlanDialogView).toBe("plans");
    expect(state.pricing.upgradePlanPendingPlan).toBeNull();
    expect(mocks.setMode).not.toHaveBeenCalled();
  });

  it("loads prices and opens the upgrade dialog outside pure mode", async () => {
    await loadPrices();
    openUpgradePlanDialog();

    expect(mocks.getPricesWithRuntimeCaching).toHaveBeenCalledTimes(1);
    expect(getAppState().pricing.initialized).toBe(true);
    expect(getAppState().pricing.upgradePlanDialog).toBe(true);
  });
});
